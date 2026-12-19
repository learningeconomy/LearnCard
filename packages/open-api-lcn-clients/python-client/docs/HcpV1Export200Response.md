# HcpV1Export200Response

## Properties

| Name            | Type                                                                                                          | Description | Notes |
| --------------- | ------------------------------------------------------------------------------------------------------------- | ----------- | ----- |
| **context**     | **List[str]**                                                                                                 |             |
| **type**        | **str**                                                                                                       |             |
| **var_schema**  | **str**                                                                                                       |             |
| **subject**     | [**HcpV1GrantsList200ResponseInnerSubject**](HcpV1GrantsList200ResponseInnerSubject.md)                       |             |
| **exported_by** | **str**                                                                                                       |             |
| **exported_at** | **str**                                                                                                       |             |
| **options**     | [**HcpV1Export200ResponseOptions**](HcpV1Export200ResponseOptions.md)                                         |             |
| **entries**     | [**List[HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1]**](HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1.md) |             |
| **versions**    | [**List[HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1]**](HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1.md) |             |
| **rules**       | **List[object]**                                                                                              |             |
| **directives**  | **List[object]**                                                                                              |             |
| **delegations** | **List[object]**                                                                                              |             |
| **audit**       | **List[object]**                                                                                              |             |

## Example

```python
from openapi_client.models.hcp_v1_export200_response import HcpV1Export200Response

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1Export200Response from a JSON string
hcp_v1_export200_response_instance = HcpV1Export200Response.from_json(json)
# print the JSON string representation of the object
print(HcpV1Export200Response.to_json())

# convert the object into a dict
hcp_v1_export200_response_dict = hcp_v1_export200_response_instance.to_dict()
# create an instance of HcpV1Export200Response from a dict
hcp_v1_export200_response_from_dict = HcpV1Export200Response.from_dict(hcp_v1_export200_response_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
