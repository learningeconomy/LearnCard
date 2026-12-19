# HcpV1EntriesCreate200ResponseAnyOf1

## Properties

| Name               | Type                                                                                                          | Description | Notes |
| ------------------ | ------------------------------------------------------------------------------------------------------------- | ----------- | ----- |
| **context**        | **List[str]**                                                                                                 |             |
| **var_schema**     | **str**                                                                                                       |             |
| **id**             | **str**                                                                                                       |             |
| **type**           | **List[str]**                                                                                                 |             |
| **subject**        | [**HcpV1EntriesCreate200ResponseAnyOf1Subject**](HcpV1EntriesCreate200ResponseAnyOf1Subject.md)               |             |
| **content**        | [**HcpV1EntriesCreate200ResponseAnyOf1Content**](HcpV1EntriesCreate200ResponseAnyOf1Content.md)               |             |
| **assertion**      | [**HcpV1EntriesCreate200ResponseAnyOf1Assertion**](HcpV1EntriesCreate200ResponseAnyOf1Assertion.md)           |             |
| **classification** | [**HcpV1EntriesCreate200ResponseAnyOf1Classification**](HcpV1EntriesCreate200ResponseAnyOf1Classification.md) |             |
| **evidence**       | **List[Dict[str, Optional[object]]]**                                                                         |             |
| **record**         | [**HcpV1EntriesCreate200ResponseAnyOf1Record**](HcpV1EntriesCreate200ResponseAnyOf1Record.md)                 |             |

## Example

```python
from openapi_client.models.hcp_v1_entries_create200_response_any_of1 import HcpV1EntriesCreate200ResponseAnyOf1

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesCreate200ResponseAnyOf1 from a JSON string
hcp_v1_entries_create200_response_any_of1_instance = HcpV1EntriesCreate200ResponseAnyOf1.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesCreate200ResponseAnyOf1.to_json())

# convert the object into a dict
hcp_v1_entries_create200_response_any_of1_dict = hcp_v1_entries_create200_response_any_of1_instance.to_dict()
# create an instance of HcpV1EntriesCreate200ResponseAnyOf1 from a dict
hcp_v1_entries_create200_response_any_of1_from_dict = HcpV1EntriesCreate200ResponseAnyOf1.from_dict(hcp_v1_entries_create200_response_any_of1_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
