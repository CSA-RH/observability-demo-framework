import inspect
from typing import Any

from fastapi import APIRouter, Depends, HTTPException  # type: ignore

import dependencies as deps
from agent_manager.OpenShiftAgentManager import AgentRequestError
from auth import CurrentUser, require_user_access
from models import AgentMetric
from responses import AUTH_ERRORS, Message, errors

router = APIRouter(prefix="/api/v1/users/{user_id}/simulation/metrics", tags=["metrics"], responses=AUTH_ERRORS)


async def _invoke_set_agent_metrics(method: str, user_id: str, payload: dict[str, Any]):
    result = deps.agent_manager.set_agent_metrics(method, user_id, payload=payload)
    if inspect.isawaitable(result):
        result = await result
    return result


@router.post("", response_model=Message)
async def create_agent_metric(user_id: str, metric: AgentMetric, current_user: CurrentUser = Depends(require_user_access)):
    try:
        message = await _invoke_set_agent_metrics("POST", user_id, metric.to_dict())
        return {"message": message or "Metric created"}
    except AgentRequestError as exc:
        raise HTTPException(status_code=exc.status, detail=exc.message) from exc


@router.put("", response_model=Message)
async def modify_agent_metric(user_id: str, metric: AgentMetric, current_user: CurrentUser = Depends(require_user_access)):
    try:
        message = await _invoke_set_agent_metrics("PUT", user_id, metric.to_dict())
        return {"message": message or "Metric updated"}
    except AgentRequestError as exc:
        raise HTTPException(status_code=exc.status, detail=exc.message) from exc
