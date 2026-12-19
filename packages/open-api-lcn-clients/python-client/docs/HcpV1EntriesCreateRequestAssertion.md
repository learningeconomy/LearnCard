# HcpV1EntriesCreateRequestAssertion

## Properties

| Name                   | Type                                                                                      | Description | Notes      |
| ---------------------- | ----------------------------------------------------------------------------------------- | ----------- | ---------- |
| **declaration_type**   | **str**                                                                                   |             |
| **confidence**         | **str**                                                                                   |             | [optional] |
| **valid_until**        | **datetime**                                                                              |             | [optional] |
| **basis**              | [**HcpV1EntriesCreateRequestAssertionBasis**](HcpV1EntriesCreateRequestAssertionBasis.md) |             | [optional] |
| **permitted_purposes** | **List[Optional[str]]**                                                                   |             | [optional] |

## Example

```python
from openapi_client.models.hcp_v1_entries_create_request_assertion import HcpV1EntriesCreateRequestAssertion

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesCreateRequestAssertion from a JSON string
hcp_v1_entries_create_request_assertion_instance = HcpV1EntriesCreateRequestAssertion.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesCreateRequestAssertion.to_json())

# convert the object into a dict
hcp_v1_entries_create_request_assertion_dict = hcp_v1_entries_create_request_assertion_instance.to_dict()
# create an instance of HcpV1EntriesCreateRequestAssertion from a dict
hcp_v1_entries_create_request_assertion_from_dict = HcpV1EntriesCreateRequestAssertion.from_dict(hcp_v1_entries_create_request_assertion_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
