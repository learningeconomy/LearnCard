# HcpV1GrantsList200ResponseInnerAccessInner

## Properties

| Name           | Type                                                                                                                            | Description | Notes                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------- |
| **type**       | **str**                                                                                                                         |             | [default to 'https://hcp.example/spec/authorization/context-access'] |
| **actions**    | **List[str]**                                                                                                                   |             |
| **categories** | **List[str]**                                                                                                                   |             |
| **purposes**   | [**List[HcpV1GrantsList200ResponseInnerAccessInnerPurposesInner]**](HcpV1GrantsList200ResponseInnerAccessInnerPurposesInner.md) |             |

## Example

```python
from openapi_client.models.hcp_v1_grants_list200_response_inner_access_inner import HcpV1GrantsList200ResponseInnerAccessInner

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1GrantsList200ResponseInnerAccessInner from a JSON string
hcp_v1_grants_list200_response_inner_access_inner_instance = HcpV1GrantsList200ResponseInnerAccessInner.from_json(json)
# print the JSON string representation of the object
print(HcpV1GrantsList200ResponseInnerAccessInner.to_json())

# convert the object into a dict
hcp_v1_grants_list200_response_inner_access_inner_dict = hcp_v1_grants_list200_response_inner_access_inner_instance.to_dict()
# create an instance of HcpV1GrantsList200ResponseInnerAccessInner from a dict
hcp_v1_grants_list200_response_inner_access_inner_from_dict = HcpV1GrantsList200ResponseInnerAccessInner.from_dict(hcp_v1_grants_list200_response_inner_access_inner_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
