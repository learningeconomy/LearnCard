# HcpV1EntriesQueryRequest

## Properties

| Name                    | Type          | Description | Notes      |
| ----------------------- | ------------- | ----------- | ---------- |
| **grant_id**            | **str**       |             | [optional] |
| **query**               | **str**       |             |
| **categories**          | **List[str]** |             | [optional] |
| **purpose**             | **str**       |             |
| **purpose_description** | **str**       |             | [optional] |
| **max_entries**         | **int**       |             | [optional] |

## Example

```python
from openapi_client.models.hcp_v1_entries_query_request import HcpV1EntriesQueryRequest

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesQueryRequest from a JSON string
hcp_v1_entries_query_request_instance = HcpV1EntriesQueryRequest.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesQueryRequest.to_json())

# convert the object into a dict
hcp_v1_entries_query_request_dict = hcp_v1_entries_query_request_instance.to_dict()
# create an instance of HcpV1EntriesQueryRequest from a dict
hcp_v1_entries_query_request_from_dict = HcpV1EntriesQueryRequest.from_dict(hcp_v1_entries_query_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
