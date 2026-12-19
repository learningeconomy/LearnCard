# HcpV1EntriesListRequest

## Properties

| Name         | Type          | Description | Notes      |
| ------------ | ------------- | ----------- | ---------- |
| **statuses** | **List[str]** |             | [optional] |

## Example

```python
from openapi_client.models.hcp_v1_entries_list_request import HcpV1EntriesListRequest

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesListRequest from a JSON string
hcp_v1_entries_list_request_instance = HcpV1EntriesListRequest.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesListRequest.to_json())

# convert the object into a dict
hcp_v1_entries_list_request_dict = hcp_v1_entries_list_request_instance.to_dict()
# create an instance of HcpV1EntriesListRequest from a dict
hcp_v1_entries_list_request_from_dict = HcpV1EntriesListRequest.from_dict(hcp_v1_entries_list_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
