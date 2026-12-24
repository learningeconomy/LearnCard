# HcpV1EntriesGetRequest

## Properties

| Name                    | Type    | Description | Notes      |
| ----------------------- | ------- | ----------- | ---------- |
| **grant_id**            | **str** |             | [optional] |
| **ref**                 | **str** |             | [optional] |
| **entry_id**            | **str** |             | [optional] |
| **purpose**             | **str** |             |
| **purpose_description** | **str** |             | [optional] |
| **version**             | **int** |             | [optional] |

## Example

```python
from openapi_client.models.hcp_v1_entries_get_request import HcpV1EntriesGetRequest

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesGetRequest from a JSON string
hcp_v1_entries_get_request_instance = HcpV1EntriesGetRequest.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesGetRequest.to_json())

# convert the object into a dict
hcp_v1_entries_get_request_dict = hcp_v1_entries_get_request_instance.to_dict()
# create an instance of HcpV1EntriesGetRequest from a dict
hcp_v1_entries_get_request_from_dict = HcpV1EntriesGetRequest.from_dict(hcp_v1_entries_get_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
