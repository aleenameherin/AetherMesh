"""Database layer supporting MongoDB (Motor) and a persistent local JSON fallback.

Implements the seven collections defined in the Software Architecture Document:
users, agents, tasks, subtasks, messages, results, approvals.
"""

from __future__ import annotations

import asyncio
from copy import deepcopy
import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from uuid import uuid4

from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorDatabase

from app.config import Settings, get_settings

COLLECTIONS = (
    "users",
    "agents",
    "tasks",
    "subtasks",
    "messages",
    "results",
    "approvals",
)


def new_id() -> str:
    """Generate a URL-safe string primary identifier."""
    return uuid4().hex


def _matches(doc: Dict[str, Any], query: Dict[str, Any]) -> bool:
    """Evaluate simple Mongo-style equality and $in/$ne queries against a document."""
    for key, expected in query.items():
        actual = doc.get(key)
        if isinstance(expected, dict):
            for op, val in expected.items():
                if op == "$in" and actual not in val:
                    return False
                if op == "$ne" and actual == val:
                    return False
        else:
            if actual != expected:
                return False
    return True


def _apply_update(doc: Dict[str, Any], update: Dict[str, Any]) -> None:
    """Apply $set and $push operators in-place to a document."""
    if "$set" in update:
        for key, value in update["$set"].items():
            doc[key] = deepcopy(value)
    if "$push" in update:
        for key, value in update["$push"].items():
            target = doc.setdefault(key, [])
            if isinstance(target, list):
                target.append(deepcopy(value))


class LocalCollection:
    """Async collection backed by an in-memory dict persisted to a JSON file."""

    def __init__(self, name: str, file_path: Path, lock: asyncio.Lock) -> None:
        self.name = name
        self.file_path = file_path
        self._lock = lock
        self._docs: List[Dict[str, Any]] = self._load()

    def _load(self) -> List[Dict[str, Any]]:
        if not self.file_path.exists():
            return []
        try:
            raw = json.loads(self.file_path.read_text(encoding="utf-8"))
            return raw if isinstance(raw, list) else []
        except (OSError, json.JSONDecodeError):
            return []

    def _persist(self) -> None:
        self.file_path.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = self.file_path.with_suffix(".tmp")
        tmp_path.write_text(json.dumps(self._docs, indent=2, default=str), encoding="utf-8")
        tmp_path.replace(self.file_path)

    async def find_one(self, query: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        async with self._lock:
            for doc in self._docs:
                if _matches(doc, query):
                    return deepcopy(doc)
            return None

    async def find_many(
        self,
        query: Optional[Dict[str, Any]] = None,
        sort: Optional[List[Tuple[str, int]]] = None,
        skip: int = 0,
        limit: int = 200,
    ) -> List[Dict[str, Any]]:
        q = query or {}
        async with self._lock:
            matched = [deepcopy(doc) for doc in self._docs if _matches(doc, q)]

        if sort:
            for field, direction in reversed(sort):
                matched.sort(key=lambda d: str(d.get(field, "")), reverse=(direction < 0))

        return matched[skip : skip + limit]

    async def insert_one(self, document: Dict[str, Any]) -> str:
        doc = deepcopy(document)
        doc.setdefault("_id", new_id())
        async with self._lock:
            self._docs.append(doc)
            self._persist()
        return str(doc["_id"])

    async def update_one(self, query: Dict[str, Any], update: Dict[str, Any]) -> int:
        async with self._lock:
            for doc in self._docs:
                if _matches(doc, query):
                    _apply_update(doc, update)
                    self._persist()
                    return 1
            return 0

    async def upsert_one(self, query: Dict[str, Any], document: Dict[str, Any]) -> str:
        async with self._lock:
            for doc in self._docs:
                if _matches(doc, query):
                    for key, value in document.items():
                        if key != "_id":
                            doc[key] = deepcopy(value)
                    self._persist()
                    return str(doc["_id"])
            doc = deepcopy(document)
            doc.setdefault("_id", new_id())
            self._docs.append(doc)
            self._persist()
            return str(doc["_id"])

    async def delete_one(self, query: Dict[str, Any]) -> int:
        async with self._lock:
            for idx, doc in enumerate(self._docs):
                if _matches(doc, query):
                    self._docs.pop(idx)
                    self._persist()
                    return 1
            return 0

    async def delete_many(self, query: Dict[str, Any]) -> int:
        async with self._lock:
            before = len(self._docs)
            self._docs = [doc for doc in self._docs if not _matches(doc, query)]
            removed = before - len(self._docs)
            if removed:
                self._persist()
            return removed

    async def count_documents(self, query: Optional[Dict[str, Any]] = None) -> int:
        q = query or {}
        async with self._lock:
            return sum(1 for doc in self._docs if _matches(doc, q))


class MongoCollectionAdapter:
    """Thin async adapter normalizing Motor collection calls to LocalCollection."""

    def __init__(self, collection: Any) -> None:
        self._col = collection

    async def find_one(self, query: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        return await self._col.find_one(query)

    async def find_many(
        self,
        query: Optional[Dict[str, Any]] = None,
        sort: Optional[List[Tuple[str, int]]] = None,
        skip: int = 0,
        limit: int = 200,
    ) -> List[Dict[str, Any]]:
        cursor = self._col.find(query or {})
        if sort:
            cursor = cursor.sort(sort)
        if skip:
            cursor = cursor.skip(skip)
        if limit:
            cursor = cursor.limit(limit)
        return await cursor.to_list(length=limit)

    async def insert_one(self, document: Dict[str, Any]) -> str:
        doc = deepcopy(document)
        doc.setdefault("_id", new_id())
        await self._col.insert_one(doc)
        return str(doc["_id"])

    async def update_one(self, query: Dict[str, Any], update: Dict[str, Any]) -> int:
        result = await self._col.update_one(query, update)
        return int(result.modified_count)

    async def upsert_one(self, query: Dict[str, Any], document: Dict[str, Any]) -> str:
        existing = await self._col.find_one(query)
        if existing:
            patch = {k: v for k, v in document.items() if k != "_id"}
            await self._col.update_one({"_id": existing["_id"]}, {"$set": patch})
            return str(existing["_id"])
        return await self.insert_one(document)

    async def delete_one(self, query: Dict[str, Any]) -> int:
        result = await self._col.delete_one(query)
        return int(result.deleted_count)

    async def delete_many(self, query: Dict[str, Any]) -> int:
        result = await self._col.delete_many(query)
        return int(result.deleted_count)

    async def count_documents(self, query: Optional[Dict[str, Any]] = None) -> int:
        return int(await self._col.count_documents(query or {}))


class DatabaseManager:
    """Manages connections and exposes all seven platform collections."""

    def __init__(self, settings: Optional[Settings] = None) -> None:
        self.settings = settings or get_settings()
        self.mode: str = "local"
        self._client: Optional[AsyncIOMotorClient] = None
        self._mongo_db: Optional[AsyncIOMotorDatabase] = None
        self._collections: Dict[str, Any] = {}

    async def connect(self) -> None:
        """Initialize MongoDB or local JSON storage according to configuration."""
        backend = self.settings.storage_backend.lower()
        use_mongo = backend == "mongo" or (backend == "auto" and bool(self.settings.mongodb_uri))

        if use_mongo:
            try:
                client = AsyncIOMotorClient(
                    self.settings.mongodb_uri,
                    serverSelectionTimeoutMS=2500,
                )
                await client.admin.command("ping")
                self._client = client
                self._mongo_db = client[self.settings.mongodb_db]
                for name in COLLECTIONS:
                    self._collections[name] = MongoCollectionAdapter(self._mongo_db[name])
                await self._ensure_mongo_indexes()
                self.mode = "mongo"
                return
            except Exception:
                if backend == "mongo":
                    raise

        data_dir = Path(self.settings.local_data_dir)
        data_dir.mkdir(parents=True, exist_ok=True)
        for name in COLLECTIONS:
            self._collections[name] = LocalCollection(
                name=name,
                file_path=data_dir / f"{name}.json",
                lock=asyncio.Lock(),
            )
        self.mode = "local"

    async def _ensure_mongo_indexes(self) -> None:
        if self._mongo_db is None:
            return
        await self._mongo_db["users"].create_index("email", unique=True)
        await self._mongo_db["agents"].create_index([("user_id", 1), ("created_at", -1)])
        await self._mongo_db["tasks"].create_index([("user_id", 1), ("created_at", -1)])
        await self._mongo_db["subtasks"].create_index([("task_id", 1), ("order", 1)])
        await self._mongo_db["messages"].create_index([("task_id", 1), ("created_at", 1)])
        await self._mongo_db["results"].create_index("task_id", unique=True)
        await self._mongo_db["approvals"].create_index([("task_id", 1), ("created_at", -1)])

    async def disconnect(self) -> None:
        if self._client is not None:
            self._client.close()
            self._client = None

    def collection(self, name: str) -> Any:
        if name not in self._collections:
            raise RuntimeError(f"Database not initialized or unknown collection: {name}")
        return self._collections[name]


db_manager = DatabaseManager()


def get_db() -> DatabaseManager:
    """FastAPI dependency returning the initialized DatabaseManager."""
    return db_manager
