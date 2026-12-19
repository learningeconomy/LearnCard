# HcpV1EntriesQuery200ResponseEntriesInnerAnyOf

## Properties

| Name               | Type                                                                                                                  | Description | Notes      |
| ------------------ | --------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **ref**            | **str**                                                                                                               |             |
| **version**        | **int**                                                                                                               |             |
| **content**        | [**HcpV1EntriesCreate200ResponseAnyOf1Content**](HcpV1EntriesCreate200ResponseAnyOf1Content.md)                       |             |
| **evidence**       | **List[Dict[str, Optional[object]]]**                                                                                 |             |
| **assertion**      | [**HcpV1EntriesCreate200ResponseAnyOf1Assertion**](HcpV1EntriesCreate200ResponseAnyOf1Assertion.md)                   |             |
| **classification** | [**HcpV1EntriesCreate200ResponseAnyOf1Classification**](HcpV1EntriesCreate200ResponseAnyOf1Classification.md)         |             |
| **standing**       | [**HcpV1EntriesQuery200ResponseEntriesInnerAnyOfStanding**](HcpV1EntriesQuery200ResponseEntriesInnerAnyOfStanding.md) |             |
| **use_until**      | **str**                                                                                                               |             |
| **suggested**      | **bool**                                                                                                              |             | [optional] |

## Example

```python
from openapi_client.models.hcp_v1_entries_query200_response_entries_inner_any_of import HcpV1EntriesQuery200ResponseEntriesInnerAnyOf

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesQuery200ResponseEntriesInnerAnyOf from a JSON string
hcp_v1_entries_query200_response_entries_inner_any_of_instance = HcpV1EntriesQuery200ResponseEntriesInnerAnyOf.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesQuery200ResponseEntriesInnerAnyOf.to_json())

# convert the object into a dict
hcp_v1_entries_query200_response_entries_inner_any_of_dict = hcp_v1_entries_query200_response_entries_inner_any_of_instance.to_dict()
# create an instance of HcpV1EntriesQuery200ResponseEntriesInnerAnyOf from a dict
hcp_v1_entries_query200_response_entries_inner_any_of_from_dict = HcpV1EntriesQuery200ResponseEntriesInnerAnyOf.from_dict(hcp_v1_entries_query200_response_entries_inner_any_of_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
