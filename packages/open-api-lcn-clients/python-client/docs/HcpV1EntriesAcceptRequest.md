# HcpV1EntriesAcceptRequest

## Properties

| Name         | Type    | Description | Notes |
| ------------ | ------- | ----------- | ----- |
| **entry_id** | **str** |             |
| **version**  | **int** |             |

## Example

```python
from openapi_client.models.hcp_v1_entries_accept_request import HcpV1EntriesAcceptRequest

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesAcceptRequest from a JSON string
hcp_v1_entries_accept_request_instance = HcpV1EntriesAcceptRequest.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesAcceptRequest.to_json())

# convert the object into a dict
hcp_v1_entries_accept_request_dict = hcp_v1_entries_accept_request_instance.to_dict()
# create an instance of HcpV1EntriesAcceptRequest from a dict
hcp_v1_entries_accept_request_from_dict = HcpV1EntriesAcceptRequest.from_dict(hcp_v1_entries_accept_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
