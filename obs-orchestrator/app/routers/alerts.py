import logging
from typing import List

from fastapi import APIRouter, Depends, HTTPException  # type: ignore

import alert_rules
import dependencies as deps
from auth import CurrentUser, require_user_access
from models import AlertCreate
from responses import AUTH_ERRORS, AlertCreated, AlertSummary, errors
from utils import print_exception

log = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/users/{user_id}/simulation/alerts", tags=["alerts"], responses=AUTH_ERRORS)


@router.post("", response_model=AlertCreated, responses=errors(400, 404))
async def create_alert(user_id: str, alert: AlertCreate, current_user: CurrentUser = Depends(require_user_access)):
    payload = alert.to_dict()
    log.info("Creating alert: ")   
    
    #Create the alert in the cluster
    scope = payload['scope']
    severity = payload['severity']
    definition= payload['definition']
    # The rule goes to the API group of the simulation's monitoring stack.
    simulation = deps.simulations.get(user_id)
    if not simulation:
        raise HTTPException(status_code=404, detail="Simulation not found")
    stack = simulation.get("monitoringType")
    log.info("Alert information: ")
    log.info(f" - Stack: {stack}")
    log.info(f" - Alert scope: {scope}.")
    log.info(f" - Severity: {severity}")
    log.info(" - Alert Definition:")
    log.debug(definition)
    
    alert_id = alert_rules.get_alert_id(payload)             
    alert_name = alert_rules.get_alert_name(payload)  
    group = alert_rules.get_alert_group(payload)
    summary = alert_rules.get_alert_summary(payload)  
    expression = alert_rules.get_alert_expression(payload)
        
    result = deps.monitoring.create_alert(user_id, stack, alert_id, alert_name, severity, group, expression, summary)
    if result is None: 
        raise HTTPException(status_code=400, detail="Error creating resource in the cluster. See logs for more information.")
    log.debug(result)

    #Persist alert definition 
    #TODO: Error handling (HTTP 400, 409, 422)
    payload['id'] = alert_id
    payload['name'] = alert_name
    deps.monitoring.save_alert_definition(user_id, payload)

    response_data = {
        "id": alert_id,
        "name": alert_name
    }
    return response_data
    
@router.delete("/{alert_id}", response_model=None, responses=errors(400))
def delete_alert(user_id, alert_id: str, current_user: CurrentUser = Depends(require_user_access)):
    alert_name=alert_id
    log.info(f"Delete alert: {alert_name}")
    
    #Delete alert from the cluster
    #TODO: Error handling (HTTP 400, 404)
    errors = ""
    resource_deletion_result = deps.monitoring.delete_alert(user_id, alert_name)
    if not resource_deletion_result['success']:
        errors += "Error deleting OpenShift alert resource. "                
        print_exception(resource_deletion_result['error'])
    definition_deletion_result = deps.monitoring.delete_alert_definition(user_id, alert_name)
    if not definition_deletion_result['success']:
        errors += "Error deleting OpenShift alert definition. "        
        print_exception(definition_deletion_result["error"])
    
    if errors != "":
        raise HTTPException(status_code=400, detail=errors)

    return None

@router.get("", response_model=List[AlertSummary])
def get_alerts(user_id: str, current_user: CurrentUser = Depends(require_user_access)):
    alerts = []
    alert_data=deps.monitoring.get_alert_definitions(user_id)
    for alert in alert_data:
        alerts.append({
            "id": alert['id'],
            "name":  alert['name'], 
            "severity": alert['severity'], 
            "scope": alert['scope'], 
            "evaluation": "1m", 
            "promQL": alert_rules.get_alert_expression(alert), 
            "summary": alert_rules.get_alert_summary(alert)
        })
    return alerts
