from datetime import timedelta
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app.core import auth
from app.services.storefront_purchase_receipts import create_purchase_tracking_token, verify_purchase_tracking_token


def test_purchase_token_is_scoped_to_store_and_order():
    store, sale = uuid4(), uuid4()
    token = create_purchase_tracking_token(store, sale)
    assert verify_purchase_tracking_token(token, store) == sale
    for invalid, target in ((token, uuid4()), (token + "x", store), ("invalid", store),
                            (auth.create_access_token({"scope": "other", "storefront_id": str(store),
                                                       "sale_id": str(sale)}), store),
                            (auth.create_access_token({"scope": "storefront_purchase_tracking", "storefront_id": str(store),
                                                       "sale_id": str(sale)}, expires_delta=timedelta(seconds=-1)), store)):
        with pytest.raises(HTTPException) as error:
            verify_purchase_tracking_token(invalid, target)
        assert error.value.status_code == 403
