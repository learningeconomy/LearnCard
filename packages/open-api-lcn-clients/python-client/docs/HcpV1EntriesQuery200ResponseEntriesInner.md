# HcpV1EntriesQuery200ResponseEntriesInner

## Properties

| Name               | Type                                                                                                                  | Description | Notes      |
| ------------------ | --------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **ref**            | **str**                                                                                                               |             |
| **version**        | **int**                                                                                                               |             |
| **content**        | [**HcpV1EntriesCreate200ResponseAnyOf1Content**](HcpV1EntriesCreate200ResponseAnyOf1Content.md)                       |             |
| **evidence**       | **List[Dict[str, object]]**                                                                                           |             |
| **assertion**      | [**HcpV1EntriesCreate200ResponseAnyOf1Assertion**](HcpV1EntriesCreate200ResponseAnyOf1Assertion.md)                   |             |
| **classification** | [**HcpV1EntriesCreate200ResponseAnyOf1Classification**](HcpV1EntriesCreate200ResponseAnyOf1Classification.md)         |             |
| **standing**       | [**HcpV1EntriesQuery200ResponseEntriesInnerAnyOfStanding**](HcpV1EntriesQuery200ResponseEntriesInnerAnyOfStanding.md) |             |
| **use_until**      | **str**                                                                                                               |             |
| **suggested**      | **bool**                                                                                                              |             | [optional] |
| **context**        | **List[str]**                                                                                                         |             |
| **var_schema**     | **str**                                                                                                               |             |
| **id**             | **str**                                                                                                               |             |
| **type**           | **List[str]**                                                                                                         |             |
| **subject**        | [**HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1Subject**](HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1Subject.md) |             |
| **record**         | [**HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1Record**](HcpV1EntriesQuery200ResponseEntriesInnerAnyOf1Record.md)   |             |

## Example

```python
from openapi_client.models.hcp_v1_entries_query200_response_entries_inner import HcpV1EntriesQuery200ResponseEntriesInner

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesQuery200ResponseEntriesInner from a JSON string
hcp_v1_entries_query200_response_entries_inner_instance = HcpV1EntriesQuery200ResponseEntriesInner.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesQuery200ResponseEntriesInner.to_json())

# convert the object into a dict
hcp_v1_entries_query200_response_entries_inner_dict = hcp_v1_entries_query200_response_entries_inner_instance.to_dict()
# create an instance of HcpV1EntriesQuery200ResponseEntriesInner from a dict
hcp_v1_entries_query200_response_entries_inner_from_dict = HcpV1EntriesQuery200ResponseEntriesInner.from_dict(hcp_v1_entries_query200_response_entries_inner_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
