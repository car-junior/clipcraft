"""Barramento de eventos: threads de trabalho publicam, WebSockets recebem."""

from __future__ import annotations

import asyncio
import json
import logging
import threading
import time

_local = threading.local()


def set_current_job(job_id: str | None) -> None:
    _local.job_id = job_id


def current_job() -> str | None:
    return getattr(_local, "job_id", None)


class EventBus:
    def __init__(self) -> None:
        self._subs: set[asyncio.Queue] = set()
        self._loop: asyncio.AbstractEventLoop | None = None
        self._lock = threading.Lock()

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def subscribe(self) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(maxsize=1000)
        with self._lock:
            self._subs.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue) -> None:
        with self._lock:
            self._subs.discard(q)

    def publish(self, kind: str, data: dict) -> None:
        if not self._loop:
            return
        msg = json.dumps({"type": kind, "data": data, "ts": time.time()}, ensure_ascii=False, default=str)
        with self._lock:
            subs = list(self._subs)
        for q in subs:
            def put(q=q):
                if not q.full():
                    q.put_nowait(msg)
            try:
                self._loop.call_soon_threadsafe(put)
            except RuntimeError:
                pass


bus = EventBus()


class BusLogHandler(logging.Handler):
    """Envia os logs do pacote clipcraft para a interface (e para o job atual)."""

    def __init__(self, on_job_log) -> None:
        super().__init__(logging.INFO)
        self.on_job_log = on_job_log

    def emit(self, record: logging.LogRecord) -> None:
        try:
            line = self.format(record)
            job_id = current_job()
            if job_id:
                self.on_job_log(job_id, record.levelname, line)
        except Exception:
            pass
