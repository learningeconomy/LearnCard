# HcpV1EntriesCreate200ResponseAnyOfAssertion

## Properties

| Name                   | Type                                                                                                        | Description | Notes      |
| ---------------------- | ----------------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **declaration_type**   | **str**                                                                                                     |             |
| **confidence**         | **str**                                                                                                     |             |
| **valid_until**        | **str**                                                                                                     |             |
| **basis**              | [**HcpV1EntriesCreate200ResponseAnyOfAssertionBasis**](HcpV1EntriesCreate200ResponseAnyOfAssertionBasis.md) |             | [optional] |
| **permitted_purposes** | **List[str]**                                                                                               |             | [optional] |

## Example

```python
from openapi_client.models.hcp_v1_entries_create200_response_any_of_assertion import HcpV1EntriesCreate200ResponseAnyOfAssertion

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesCreate200ResponseAnyOfAssertion from a JSON string
hcp_v1_entries_create200_response_any_of_assertion_instance = HcpV1EntriesCreate200ResponseAnyOfAssertion.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesCreate200ResponseAnyOfAssertion.to_json())

# convert the object into a dict
hcp_v1_entries_create200_response_any_of_assertion_dict = hcp_v1_entries_create200_response_any_of_assertion_instance.to_dict()
# create an instance of HcpV1EntriesCreate200ResponseAnyOfAssertion from a dict
hcp_v1_entries_create200_response_any_of_assertion_from_dict = HcpV1EntriesCreate200ResponseAnyOfAssertion.from_dict(hcp_v1_entries_create200_response_any_of_assertion_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
