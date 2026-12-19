# HcpV1EntriesCreateRequestAssertionBasis

## Properties

| Name           | Type          | Description | Notes      |
| -------------- | ------------- | ----------- | ---------- |
| **drawn_from** | **List[str]** |             | [optional] |
| **task**       | **str**       |             | [optional] |
| **setting**    | **str**       |             | [optional] |
| **rationale**  | **str**       |             | [optional] |

## Example

```python
from openapi_client.models.hcp_v1_entries_create_request_assertion_basis import HcpV1EntriesCreateRequestAssertionBasis

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesCreateRequestAssertionBasis from a JSON string
hcp_v1_entries_create_request_assertion_basis_instance = HcpV1EntriesCreateRequestAssertionBasis.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesCreateRequestAssertionBasis.to_json())

# convert the object into a dict
hcp_v1_entries_create_request_assertion_basis_dict = hcp_v1_entries_create_request_assertion_basis_instance.to_dict()
# create an instance of HcpV1EntriesCreateRequestAssertionBasis from a dict
hcp_v1_entries_create_request_assertion_basis_from_dict = HcpV1EntriesCreateRequestAssertionBasis.from_dict(hcp_v1_entries_create_request_assertion_basis_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
