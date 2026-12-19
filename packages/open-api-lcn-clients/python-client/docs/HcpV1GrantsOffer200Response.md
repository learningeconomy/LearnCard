# HcpV1GrantsOffer200Response

## Properties

| Name             | Type                                                                                            | Description | Notes |
| ---------------- | ----------------------------------------------------------------------------------------------- | ----------- | ----- |
| **contract_uri** | **str**                                                                                         |             |
| **version**      | **int**                                                                                         |             |
| **name**         | **str**                                                                                         |             |
| **owner**        | [**HcpV1GrantsOffer200ResponseOwner**](HcpV1GrantsOffer200ResponseOwner.md)                     |             |
| **agents**       | **List[str]**                                                                                   |             |
| **access**       | [**List[HcpV1GrantsCreate200ResponseAccessInner]**](HcpV1GrantsCreate200ResponseAccessInner.md) |             |
| **duration**     | **str**                                                                                         |             |
| **expires_at**   | **str**                                                                                         |             |

## Example

```python
from openapi_client.models.hcp_v1_grants_offer200_response import HcpV1GrantsOffer200Response

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1GrantsOffer200Response from a JSON string
hcp_v1_grants_offer200_response_instance = HcpV1GrantsOffer200Response.from_json(json)
# print the JSON string representation of the object
print(HcpV1GrantsOffer200Response.to_json())

# convert the object into a dict
hcp_v1_grants_offer200_response_dict = hcp_v1_grants_offer200_response_instance.to_dict()
# create an instance of HcpV1GrantsOffer200Response from a dict
hcp_v1_grants_offer200_response_from_dict = HcpV1GrantsOffer200Response.from_dict(hcp_v1_grants_offer200_response_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
