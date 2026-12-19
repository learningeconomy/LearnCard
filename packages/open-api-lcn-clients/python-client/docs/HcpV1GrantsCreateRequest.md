# HcpV1GrantsCreateRequest

## Properties

| Name           | Type                                                                                    | Description | Notes      |
| -------------- | --------------------------------------------------------------------------------------- | ----------- | ---------- |
| **client**     | [**HcpV1GrantsCreateRequestClient**](HcpV1GrantsCreateRequestClient.md)                 |             |
| **access**     | [**List[HcpV1GrantsCreateRequestAccessInner]**](HcpV1GrantsCreateRequestAccessInner.md) |             | [optional] |
| **grant_type** | **str**                                                                                 |             | [optional] |
| **expires_at** | **datetime**                                                                            |             | [optional] |
| **can_write**  | **bool**                                                                                |             | [optional] |
| **duration**   | **str**                                                                                 |             | [optional] |
| **reissue**    | **bool**                                                                                |             | [optional] |
| **source**     | [**HcpV1GrantsCreateRequestSource**](HcpV1GrantsCreateRequestSource.md)                 |             | [optional] |

## Example

```python
from openapi_client.models.hcp_v1_grants_create_request import HcpV1GrantsCreateRequest

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1GrantsCreateRequest from a JSON string
hcp_v1_grants_create_request_instance = HcpV1GrantsCreateRequest.from_json(json)
# print the JSON string representation of the object
print(HcpV1GrantsCreateRequest.to_json())

# convert the object into a dict
hcp_v1_grants_create_request_dict = hcp_v1_grants_create_request_instance.to_dict()
# create an instance of HcpV1GrantsCreateRequest from a dict
hcp_v1_grants_create_request_from_dict = HcpV1GrantsCreateRequest.from_dict(hcp_v1_grants_create_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
