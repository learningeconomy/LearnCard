# HcpV1GrantsCreateRequestAccessInner

## Properties

| Name           | Type                                                                                                              | Description | Notes                                                                           |
| -------------- | ----------------------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------- |
| **type**       | **str**                                                                                                           |             | [optional] [default to 'https://hcp.example/spec/authorization/context-access'] |
| **actions**    | **List[str]**                                                                                                     |             |
| **categories** | **List[str]**                                                                                                     |             |
| **purposes**   | [**List[HcpV1GrantsCreateRequestAccessInnerPurposesInner]**](HcpV1GrantsCreateRequestAccessInnerPurposesInner.md) |             |

## Example

```python
from openapi_client.models.hcp_v1_grants_create_request_access_inner import HcpV1GrantsCreateRequestAccessInner

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1GrantsCreateRequestAccessInner from a JSON string
hcp_v1_grants_create_request_access_inner_instance = HcpV1GrantsCreateRequestAccessInner.from_json(json)
# print the JSON string representation of the object
print(HcpV1GrantsCreateRequestAccessInner.to_json())

# convert the object into a dict
hcp_v1_grants_create_request_access_inner_dict = hcp_v1_grants_create_request_access_inner_instance.to_dict()
# create an instance of HcpV1GrantsCreateRequestAccessInner from a dict
hcp_v1_grants_create_request_access_inner_from_dict = HcpV1GrantsCreateRequestAccessInner.from_dict(hcp_v1_grants_create_request_access_inner_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
