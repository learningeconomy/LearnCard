# HcpV1EntriesCreate200Response

## Properties

| Name               | Type                                                                                                          | Description | Notes      |
| ------------------ | ------------------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **ref**            | **str**                                                                                                       |             |
| **version**        | **int**                                                                                                       |             |
| **content**        | [**HcpV1EntriesCreate200ResponseAnyOf1Content**](HcpV1EntriesCreate200ResponseAnyOf1Content.md)               |             |
| **evidence**       | **List[Dict[str, object]]**                                                                                   |             |
| **assertion**      | [**HcpV1EntriesCreate200ResponseAnyOf1Assertion**](HcpV1EntriesCreate200ResponseAnyOf1Assertion.md)           |             |
| **classification** | [**HcpV1EntriesCreate200ResponseAnyOf1Classification**](HcpV1EntriesCreate200ResponseAnyOf1Classification.md) |             |
| **standing**       | [**HcpV1EntriesCreate200ResponseAnyOfStanding**](HcpV1EntriesCreate200ResponseAnyOfStanding.md)               |             |
| **use_until**      | **str**                                                                                                       |             |
| **suggested**      | **bool**                                                                                                      |             | [optional] |
| **context**        | **List[str]**                                                                                                 |             |
| **var_schema**     | **str**                                                                                                       |             |
| **id**             | **str**                                                                                                       |             |
| **type**           | **List[str]**                                                                                                 |             |
| **subject**        | [**HcpV1EntriesCreate200ResponseAnyOf1Subject**](HcpV1EntriesCreate200ResponseAnyOf1Subject.md)               |             |
| **record**         | [**HcpV1EntriesCreate200ResponseAnyOf1Record**](HcpV1EntriesCreate200ResponseAnyOf1Record.md)                 |             |

## Example

```python
from openapi_client.models.hcp_v1_entries_create200_response import HcpV1EntriesCreate200Response

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesCreate200Response from a JSON string
hcp_v1_entries_create200_response_instance = HcpV1EntriesCreate200Response.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesCreate200Response.to_json())

# convert the object into a dict
hcp_v1_entries_create200_response_dict = hcp_v1_entries_create200_response_instance.to_dict()
# create an instance of HcpV1EntriesCreate200Response from a dict
hcp_v1_entries_create200_response_from_dict = HcpV1EntriesCreate200Response.from_dict(hcp_v1_entries_create200_response_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
