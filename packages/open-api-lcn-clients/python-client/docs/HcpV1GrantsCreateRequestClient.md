# HcpV1GrantsCreateRequestClient

## Properties

| Name     | Type    | Description | Notes      |
| -------- | ------- | ----------- | ---------- |
| **id**   | **str** |             |
| **name** | **str** |             | [optional] |

## Example

```python
from openapi_client.models.hcp_v1_grants_create_request_client import HcpV1GrantsCreateRequestClient

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1GrantsCreateRequestClient from a JSON string
hcp_v1_grants_create_request_client_instance = HcpV1GrantsCreateRequestClient.from_json(json)
# print the JSON string representation of the object
print(HcpV1GrantsCreateRequestClient.to_json())

# convert the object into a dict
hcp_v1_grants_create_request_client_dict = hcp_v1_grants_create_request_client_instance.to_dict()
# create an instance of HcpV1GrantsCreateRequestClient from a dict
hcp_v1_grants_create_request_client_from_dict = HcpV1GrantsCreateRequestClient.from_dict(hcp_v1_grants_create_request_client_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
