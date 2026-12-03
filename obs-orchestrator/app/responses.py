"""Response bodies of the API, as published in the OpenAPI spec (`/docs`, `/openapi.json`).

They describe what the routers return today. Stored documents (users, simulations, operations)
keep fields the API does not know about (`extra="allow"`), so a model never drops data the
console saved.
"""
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict  # type: ignore

from models import MonitoringType


class Document(BaseModel):
    model_config = ConfigDict(extra="allow")


# --- errors ---------------------------------------------------------------------------------------

class ErrorResponse(BaseModel):
    """Every error (HTTPException, validation, unexpected) has this shape."""
    message: str
    details: Optional[Any] = None


def errors(*codes: int) -> Dict[int | str, Dict[str, Any]]:
    """`responses=` entries documenting error codes with the common error body."""
    descriptions = {
        400: "Invalid request (e.g. username rules) or the cluster rejected it",
        401: "Missing or invalid token",
        403: "Not an administrator, or acting on another user",
        404: "Not found",
        409: "Already exists",
        422: "Request body or parameters do not match the schema",
    }
    return {code: {"model": ErrorResponse, "description": descriptions.get(code, "Error")} for code in codes}


# Per-user endpoints: authentication, authorization, and malformed parameters or bodies (the
# validation handler answers with ErrorResponse, not FastAPI's default HTTPValidationError).
AUTH_ERRORS = errors(401, 403, 422)


# --- async operations -----------------------------------------------------------------------------

OperationStatus = Literal["pending", "running", "succeeded", "failed"]


class OperationAccepted(BaseModel):
    """202 Accepted: poll `GET /api/v1/operations/{operationId}`."""
    operationId: str
    status: Literal["pending"]


class Operation(Document):
    id: str
    type: str
    status: OperationStatus
    metadata: Dict[str, Any] = {}
    result: Optional[Any] = None
    error: Optional[str] = None
    createdAt: Optional[str] = None
    updatedAt: Optional[str] = None


# --- users ----------------------------------------------------------------------------------------

class User(Document):
    username: str
    password: Optional[str] = None


# --- simulation -----------------------------------------------------------------------------------

class Agent(Document):
    id: str
    type: str
    nextHop: List[str] = []
    dns: Optional[str] = None
    """`<agent>.<user namespace>.svc`, set once the agent is deployed."""
    port: Optional[int] = None
    pod: Optional[str] = None
    """Current pod name; None while the pod is being (re)created."""
    metrics: Optional[List[Dict[str, Any]]] = None


class Simulation(Document):
    agents: List[Agent]
    layout: List[Dict[str, Any]] = []
    monitoringType: Optional[MonitoringType] = None


class Message(BaseModel):
    message: str


# --- alerts ---------------------------------------------------------------------------------------

class AlertCreated(BaseModel):
    id: str
    name: str


class AlertSummary(BaseModel):
    id: str
    name: str
    severity: str
    scope: Literal["metricAgent", "custom"]
    evaluation: str
    promQL: str
    summary: str


# --- cluster information --------------------------------------------------------------------------

class ClusterInfo(Document):
    """Cluster identity and links for the console. Only `Connected` when the cluster is unreachable."""
    Connected: bool
    Name: Optional[str] = None
    Namespace: Optional[str] = None
    AppNamespace: Optional[str] = None
    UserNamespacePrefix: Optional[str] = None
    ConsoleURL: Optional[str] = None
    apiLogsURL: Optional[str] = None
    JaegerUI: Optional[str] = None
    GrafanaURL: Optional[str] = None
    Users: Optional[List[User]] = None
