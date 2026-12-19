# HcpV1EntriesCreate200ResponseAnyOf

## Properties

| Name               | Type                                                                                                        | Description | Notes      |
| ------------------ | ----------------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **ref**            | **str**                                                                                                     |             |
| **version**        | **int**                                                                                                     |             |
| **content**        | [**HcpV1EntriesCreate200ResponseAnyOfContent**](HcpV1EntriesCreate200ResponseAnyOfContent.md)               |             |
| **evidence**       | **List[Dict[str, Optional[object]]]**                                                                       |             |
| **assertion**      | [**HcpV1EntriesCreate200ResponseAnyOfAssertion**](HcpV1EntriesCreate200ResponseAnyOfAssertion.md)           |             |
| **classification** | [**HcpV1EntriesCreate200ResponseAnyOfClassification**](HcpV1EntriesCreate200ResponseAnyOfClassification.md) |             |
| **standing**       | [**HcpV1EntriesCreate200ResponseAnyOfStanding**](HcpV1EntriesCreate200ResponseAnyOfStanding.md)             |             |
| **use_until**      | **str**                                                                                                     |             |
| **suggested**      | **bool**                                                                                                    |             | [optional] |

## Example

```python
from openapi_client.models.hcp_v1_entries_create200_response_any_of import HcpV1EntriesCreate200ResponseAnyOf

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesCreate200ResponseAnyOf from a JSON string
hcp_v1_entries_create200_response_any_of_instance = HcpV1EntriesCreate200ResponseAnyOf.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesCreate200ResponseAnyOf.to_json())

# convert the object into a dict
hcp_v1_entries_create200_response_any_of_dict = hcp_v1_entries_create200_response_any_of_instance.to_dict()
# create an instance of HcpV1EntriesCreate200ResponseAnyOf from a dict
hcp_v1_entries_create200_response_any_of_from_dict = HcpV1EntriesCreate200ResponseAnyOf.from_dict(hcp_v1_entries_create200_response_any_of_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
