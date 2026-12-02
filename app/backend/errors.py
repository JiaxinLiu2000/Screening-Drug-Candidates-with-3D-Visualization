"""The one error shape every endpoint returns.

Its own module because both the main app and the docking router raise it, and
having the router import it from `main` would make the two files import each
other.
"""
from __future__ import annotations

from fastapi import HTTPException

#: Which codes read as "this is broken" rather than "this needs your attention".
#: The interface has exactly three reserved semantic colours and `tone` picks
#: one, so the mapping lives here rather than being re-derived from the status
#: code in the client.
DANGER_CODES = frozenset({"internal", "job_lost", "model_missing"})


def error_body(code: str, message: str, fix: str | None = None) -> dict:
    """Build the error envelope.

    Before this, failures were `{"detail": "<string>"}` except Pydantic's, which
    were `{"detail": [ {...}, ... ]}`; the client could only branch on the status
    code, and rendering the array put `[object Object]` on screen. `code` is what
    the interface switches on, `message` is a human fallback, and `fix` carries
    the command that repairs it when there is one -- a fresh clone being told
    only "model missing" has to go looking.
    """
    body: dict = {"code": code, "message": message,
                  "tone": "danger" if code in DANGER_CODES else "warn"}
    if fix:
        body["fix"] = fix
    return {"error": body}


class ApiError(HTTPException):
    """An HTTPException that already carries a code and a tone."""

    def __init__(self, status_code: int, code: str, message: str,
                 fix: str | None = None) -> None:
        super().__init__(status_code=status_code,
                         detail=error_body(code, message, fix))
        self.code = code
