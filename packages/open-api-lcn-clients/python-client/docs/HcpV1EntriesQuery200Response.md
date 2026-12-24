# HcpV1EntriesQuery200Response

## Properties

| Name                    | Type                                                                                              | Description | Notes |
| ----------------------- | ------------------------------------------------------------------------------------------------- | ----------- | ----- |
| **entries**             | [**List[HcpV1EntriesQuery200ResponseEntriesInner]**](HcpV1EntriesQuery200ResponseEntriesInner.md) |             |
| **retrieval_id**        | **str**                                                                                           |             |
| **minimization**        | [**HcpV1EntriesQuery200ResponseMinimization**](HcpV1EntriesQuery200ResponseMinimization.md)       |             |
| **categories_searched** | **List[str]**                                                                                     |             |
| **directives**          | **List[object]**                                                                                  |             |
| **timestamp**           | **str**                                                                                           |             |

## Example

```python
from openapi_client.models.hcp_v1_entries_query200_response import HcpV1EntriesQuery200Response

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesQuery200Response from a JSON string
hcp_v1_entries_query200_response_instance = HcpV1EntriesQuery200Response.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesQuery200Response.to_json())

# convert the object into a dict
hcp_v1_entries_query200_response_dict = hcp_v1_entries_query200_response_instance.to_dict()
# create an instance of HcpV1EntriesQuery200Response from a dict
hcp_v1_entries_query200_response_from_dict = HcpV1EntriesQuery200Response.from_dict(hcp_v1_entries_query200_response_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
