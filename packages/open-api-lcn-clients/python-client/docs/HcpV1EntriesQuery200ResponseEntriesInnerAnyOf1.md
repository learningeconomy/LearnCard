# HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1

## Properties

| Name               | Type                                                                                                                  | Description | Notes |
| ------------------ | --------------------------------------------------------------------------------------------------------------------- | ----------- | ----- |
| **context**        | **List[str]**                                                                                                         |             |
| **var_schema**     | **str**                                                                                                               |             |
| **id**             | **str**                                                                                                               |             |
| **type**           | **List[str]**                                                                                                         |             |
| **subject**        | [**HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1Subject**](HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1Subject.md) |             |
| **content**        | [**HcpV1EntriesCreate200ResponseAnyOf1Content**](HcpV1EntriesCreate200ResponseAnyOf1Content.md)                       |             |
| **assertion**      | [**HcpV1EntriesCreate200ResponseAnyOf1Assertion**](HcpV1EntriesCreate200ResponseAnyOf1Assertion.md)                   |             |
| **classification** | [**HcpV1EntriesCreate200ResponseAnyOf1Classification**](HcpV1EntriesCreate200ResponseAnyOf1Classification.md)         |             |
| **evidence**       | **List[Dict[str, Optional[object]]]**                                                                                 |             |
| **record**         | [**HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1Record**](HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1Record.md)   |             |

## Example

```python
from openapi_client.models.hcp_v1_entries_query200_response_entries_inner_any_of1 import HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1 from a JSON string
hcp_v1_entries_query200_response_entries_inner_any_of1_instance = HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1.to_json())

# convert the object into a dict
hcp_v1_entries_query200_response_entries_inner_any_of1_dict = hcp_v1_entries_query200_response_entries_inner_any_of1_instance.to_dict()
# create an instance of HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1 from a dict
hcp_v1_entries_query200_response_entries_inner_any_of1_from_dict = HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1.from_dict(hcp_v1_entries_query200_response_entries_inner_any_of1_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
