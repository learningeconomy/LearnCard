# HcpV1EntriesCreate200ResponseAnyOf1Assertion

## Properties

| Name                   | Type                                                                                                          | Description | Notes      |
| ---------------------- | ------------------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **declaration_type**   | **str**                                                                                                       |             |
| **confidence**         | **str**                                                                                                       |             |
| **valid_until**        | **str**                                                                                                       |             |
| **basis**              | [**HcpV1EntriesCreate200ResponseAnyOf1AssertionBasis**](HcpV1EntriesCreate200ResponseAnyOf1AssertionBasis.md) |             | [optional] |
| **permitted_purposes** | **List[str]**                                                                                                 |             | [optional] |

## Example

```python
from openapi_client.models.hcp_v1_entries_create200_response_any_of1_assertion import HcpV1EntriesCreate200ResponseAnyOf1Assertion

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesCreate200ResponseAnyOf1Assertion from a JSON string
hcp_v1_entries_create200_response_any_of1_assertion_instance = HcpV1EntriesCreate200ResponseAnyOf1Assertion.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesCreate200ResponseAnyOf1Assertion.to_json())

# convert the object into a dict
hcp_v1_entries_create200_response_any_of1_assertion_dict = hcp_v1_entries_create200_response_any_of1_assertion_instance.to_dict()
# create an instance of HcpV1EntriesCreate200ResponseAnyOf1Assertion from a dict
hcp_v1_entries_create200_response_any_of1_assertion_from_dict = HcpV1EntriesCreate200ResponseAnyOf1Assertion.from_dict(hcp_v1_entries_create200_response_any_of1_assertion_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
