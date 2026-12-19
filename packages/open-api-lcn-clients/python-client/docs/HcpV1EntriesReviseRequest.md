# HcpV1EntriesReviseRequest

## Properties

| Name                 | Type                                                                            | Description | Notes      |
| -------------------- | ------------------------------------------------------------------------------- | ----------- | ---------- |
| **grant_id**         | **str**                                                                         |             | [optional] |
| **ref**              | **str**                                                                         |             | [optional] |
| **entry_id**         | **str**                                                                         |             | [optional] |
| **expected_version** | **int**                                                                         |             |
| **content**          | [**HcpV1EntriesCreateRequestContent**](HcpV1EntriesCreateRequestContent.md)     |             |
| **evidence**         | **List[Dict[str, Optional[object]]]**                                           |             | [optional] |
| **reason**           | **str**                                                                         |             |
| **assertion**        | [**HcpV1EntriesReviseRequestAssertion**](HcpV1EntriesReviseRequestAssertion.md) |             | [optional] |
| **record**           | [**HcpV1EntriesCreateRequestRecord**](HcpV1EntriesCreateRequestRecord.md)       |             |

## Example

```python
from openapi_client.models.hcp_v1_entries_revise_request import HcpV1EntriesReviseRequest

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesReviseRequest from a JSON string
hcp_v1_entries_revise_request_instance = HcpV1EntriesReviseRequest.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesReviseRequest.to_json())

# convert the object into a dict
hcp_v1_entries_revise_request_dict = hcp_v1_entries_revise_request_instance.to_dict()
# create an instance of HcpV1EntriesReviseRequest from a dict
hcp_v1_entries_revise_request_from_dict = HcpV1EntriesReviseRequest.from_dict(hcp_v1_entries_revise_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
