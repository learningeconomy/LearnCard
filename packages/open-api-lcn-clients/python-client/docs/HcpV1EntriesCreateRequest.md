# HcpV1EntriesCreateRequest

## Properties

| Name               | Type                                                                                      | Description | Notes      |
| ------------------ | ----------------------------------------------------------------------------------------- | ----------- | ---------- |
| **grant_id**       | **str**                                                                                   |             | [optional] |
| **var_schema**     | **str**                                                                                   |             |
| **subject**        | [**HcpV1EntriesCreateRequestSubject**](HcpV1EntriesCreateRequestSubject.md)               |             |
| **content**        | [**HcpV1EntriesCreateRequestContent**](HcpV1EntriesCreateRequestContent.md)               |             |
| **evidence**       | **List[Dict[str, Optional[object]]]**                                                     |             | [optional] |
| **classification** | [**HcpV1EntriesCreateRequestClassification**](HcpV1EntriesCreateRequestClassification.md) |             |
| **assertion**      | [**HcpV1EntriesCreateRequestAssertion**](HcpV1EntriesCreateRequestAssertion.md)           |             |
| **record**         | [**HcpV1EntriesCreateRequestRecord**](HcpV1EntriesCreateRequestRecord.md)                 |             |

## Example

```python
from openapi_client.models.hcp_v1_entries_create_request import HcpV1EntriesCreateRequest

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesCreateRequest from a JSON string
hcp_v1_entries_create_request_instance = HcpV1EntriesCreateRequest.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesCreateRequest.to_json())

# convert the object into a dict
hcp_v1_entries_create_request_dict = hcp_v1_entries_create_request_instance.to_dict()
# create an instance of HcpV1EntriesCreateRequest from a dict
hcp_v1_entries_create_request_from_dict = HcpV1EntriesCreateRequest.from_dict(hcp_v1_entries_create_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
