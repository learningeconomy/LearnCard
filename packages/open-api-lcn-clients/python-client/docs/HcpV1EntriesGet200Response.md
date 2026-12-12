# HcpV1EntriesGet200Response

## Properties

| Name             | Type                                                                                        | Description | Notes |
| ---------------- | ------------------------------------------------------------------------------------------- | ----------- | ----- |
| **entry**        | [**HcpV1EntriesQuery200ResponseEntriesInner**](HcpV1EntriesQuery200ResponseEntriesInner.md) |             |
| **retrieval_id** | **str**                                                                                     |             |
| **minimization** | [**HcpV1EntriesGet200ResponseMinimization**](HcpV1EntriesGet200ResponseMinimization.md)     |             |
| **directives**   | **List[object]**                                                                            |             |
| **timestamp**    | **str**                                                                                     |             |

## Example

```python
from openapi_client.models.hcp_v1_entries_get200_response import HcpV1EntriesGet200Response

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesGet200Response from a JSON string
hcp_v1_entries_get200_response_instance = HcpV1EntriesGet200Response.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesGet200Response.to_json())

# convert the object into a dict
hcp_v1_entries_get200_response_dict = hcp_v1_entries_get200_response_instance.to_dict()
# create an instance of HcpV1EntriesGet200Response from a dict
hcp_v1_entries_get200_response_from_dict = HcpV1EntriesGet200Response.from_dict(hcp_v1_entries_get200_response_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
