# HcpV1EntriesList200Response

## Properties

| Name          | Type                                                                                                          | Description | Notes |
| ------------- | ------------------------------------------------------------------------------------------------------------- | ----------- | ----- |
| **subject**   | [**HcpV1EntriesList200ResponseSubject**](HcpV1EntriesList200ResponseSubject.md)                               |             |
| **entries**   | [**List[HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1]**](HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1.md) |             |
| **truncated** | **bool**                                                                                                      |             |

## Example

```python
from openapi_client.models.hcp_v1_entries_list200_response import HcpV1EntriesList200Response

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesList200Response from a JSON string
hcp_v1_entries_list200_response_instance = HcpV1EntriesList200Response.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesList200Response.to_json())

# convert the object into a dict
hcp_v1_entries_list200_response_dict = hcp_v1_entries_list200_response_instance.to_dict()
# create an instance of HcpV1EntriesList200Response from a dict
hcp_v1_entries_list200_response_from_dict = HcpV1EntriesList200Response.from_dict(hcp_v1_entries_list200_response_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
