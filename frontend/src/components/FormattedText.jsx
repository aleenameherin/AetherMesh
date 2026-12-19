import { useState } from "react";

function tryParseJson(text) {
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

function renderInline(text) {
  const parts = [];
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match;
  let key = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code key={key++} className="inline-code">
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      parts.push(<em key={key++}>{token.slice(1, -1)}</em>);
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function JsonPayloadCard({ parsed, rawText }) {
  const [showRaw, setShowRaw] = useState(false);

  const isPendingStep =
    parsed &&
    !Array.isArray(parsed) &&
    parsed.status === "pending" &&
    parsed.result === null &&
    (parsed.platform || parsed.agentName || parsed.department || parsed.instruction);

  if (isPendingStep) {
    return (
      <div className="json-summary-card">
        <div className="json-summary-header">
          <span className="badge badge-awaiting_approval">Pending Workflow Step</span>
          <span className="muted" style={{ fontSize: "0.78rem" }}>
            {parsed.platform || "SNS Workbench"} • {parsed.department || parsed.role || "Agent"}
          </span>
        </div>
        <div style={{ fontSize: "0.86rem", marginTop: 6 }}>
          <strong>{parsed.agentName || "Agent"}</strong> received the prompt, but SNS Workbench
          returned <code>status: &quot;pending&quot;</code> and <code>result: null</code> instead of
          AI output. Wire <strong>Switch → AI Agent → Code 3 → Respond to Webhook</strong> and click{" "}
          <strong>Update Live</strong>.
        </div>
        {parsed.instruction && (
          <div className="muted" style={{ fontSize: "0.8rem", marginTop: 6 }}>
            <strong>Prompt sent:</strong> {parsed.instruction}
          </div>
        )}
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          style={{ marginTop: 8 }}
          onClick={() => setShowRaw((v) => !v)}
        >
          {showRaw ? "Hide Raw JSON" : "View Raw JSON"}
        </button>
        {showRaw && <pre className="json-pre">{JSON.stringify(parsed, null, 2)}</pre>}
      </div>
    );
  }

  return (
    <div className="json-summary-card">
      <div className="json-summary-header">
        <span className="chip">Structured JSON Output</span>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => setShowRaw((v) => !v)}
        >
          {showRaw ? "Collapse JSON" : "Expand JSON"}
        </button>
      </div>
      {showRaw ? (
        <pre className="json-pre">{JSON.stringify(parsed, null, 2)}</pre>
      ) : (
        <div className="muted" style={{ fontSize: "0.82rem", marginTop: 6 }}>
          {rawText.slice(0, 180)}
          {rawText.length > 180 ? "..." : ""}
        </div>
      )}
    </div>
  );
}

/**
 * Safely renders Markdown (headings, bold, inline code, lists, dividers, code blocks)
 * or structured JSON payloads into clean, readable JSX.
 */
export default function FormattedText({ content, className = "" }) {
  if (!content) return null;
  const text = typeof content === "string" ? content : JSON.stringify(content, null, 2);
  const parsedJson = tryParseJson(text);

  if (parsedJson) {
    return (
      <div className={`formatted-text ${className}`}>
        <JsonPayloadCard parsed={parsedJson} rawText={text} />
      </div>
    );
  }

  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const codeLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push(
        <pre key={blockKey++} className="json-pre">
          {codeLines.join("\n")}
        </pre>
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={blockKey++} className="md-hr" />);
      i += 1;
      continue;
    }

    // Headings
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const body = renderInline(headingMatch[2]);
      if (level === 1) blocks.push(<h3 key={blockKey++} className="md-h1">{body}</h3>);
      else if (level === 2) blocks.push(<h4 key={blockKey++} className="md-h2">{body}</h4>);
      else blocks.push(<h5 key={blockKey++} className="md-h3">{body}</h5>);
      i += 1;
      continue;
    }

    // Unordered list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ul key={blockKey++} className="md-list">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ol key={blockKey++} className="md-list">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (collect consecutive non-special lines)
    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith("```") &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim()) &&
      !/^#{1,4}\s+/.test(lines[i].trim()) &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    blocks.push(
      <p key={blockKey++} className="md-p">
        {renderInline(paraLines.join(" "))}
      </p>
    );
  }

  return <div className={`formatted-text ${className}`}>{blocks}</div>;
}
