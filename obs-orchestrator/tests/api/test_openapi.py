"""The OpenAPI spec documents every endpoint's responses (the API contract)."""
import pytest

import main

# Endpoints that answer without a body on success.
NO_BODY = {("delete", "/api/v1/users/{user_id}/simulation/alerts/{alert_id}")}


@pytest.fixture(scope="module")
def spec():
    return main.app.openapi()


def operations(spec):
    for path, methods in spec["paths"].items():
        if not path.startswith("/api/v1"):
            continue
        for method, operation in methods.items():
            yield method, path, operation


def test_every_endpoint_documents_its_success_body(spec):
    missing = []
    for method, path, operation in operations(spec):
        success = {code: r for code, r in operation["responses"].items() if code.startswith("2")}
        assert success, f"{method.upper()} {path} has no 2xx response"
        if (method, path) in NO_BODY:
            continue
        schema = next(iter(success.values())).get("content", {}).get("application/json", {}).get("schema", {})
        if not schema:  # `{}` means "anything": the endpoint returns an undocumented shape
            missing.append(f"{method.upper()} {path}")
    assert missing == []


def test_errors_use_the_common_error_body(spec):
    for method, path, operation in operations(spec):
        for code, response in operation["responses"].items():
            if code.startswith("2"):
                continue
            ref = response["content"]["application/json"]["schema"]["$ref"]
            # The API's handlers answer every error with {"message": ...}: never HTTPValidationError.
            assert ref.endswith("/ErrorResponse"), f"{method.upper()} {path} {code}: {ref}"


def test_every_endpoint_documents_authentication_errors(spec):
    for method, path, operation in operations(spec):
        assert "401" in operation["responses"], f"{method.upper()} {path} does not document 401"


def test_async_endpoints_return_an_operation_reference(spec):
    accepted = [(m, p) for m, p, op in operations(spec) if "202" in op["responses"]]
    assert accepted, "no 202 endpoints found"
    for method, path in accepted:
        schema = spec["paths"][path][method]["responses"]["202"]["content"]["application/json"]["schema"]
        assert schema["$ref"].endswith("/OperationAccepted"), f"{method.upper()} {path}"


def test_agent_payloads_use_dns(spec):
    schemas = spec["components"]["schemas"]
    assert "dns" in schemas["AgentMetric"]["required"]
    assert "ip" not in schemas["AgentMetric"]["properties"]
    assert "dns" in schemas["Agent"]["properties"]
