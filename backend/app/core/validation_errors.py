from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


async def request_validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    # Exclude raw inputs, which can contain secrets or non-JSON numeric values.
    errors = [{"loc": list(error["loc"]), "msg": error["msg"], "type": error["type"]}
              for error in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": errors})
