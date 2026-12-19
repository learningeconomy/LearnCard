# StorageResolve200ResponseAnyOfAnyOf1Hcp

## Properties

| Name                 | Type                                                                                                                      | Description | Notes      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **agents**           | **List[str]**                                                                                                             |             |
| **categories**       | **List[str]**                                                                                                             |             |
| **actions**          | **List[str]**                                                                                                             |             |
| **category_actions** | **Dict[str, List[str]]**                                                                                                  |             | [optional] |
| **purposes**         | [**List[StorageResolve200ResponseAnyOfAnyOf1HcpPurposesInner]**](StorageResolve200ResponseAnyOfAnyOf1HcpPurposesInner.md) |             |
| **duration**         | **str**                                                                                                                   |             |

## Example

```python
from openapi_client.models.storage_resolve200_response_any_of_any_of1_hcp import StorageResolve200ResponseAnyOfAnyOf1Hcp

# TODO update the JSON string below
json = "{}"
# create an instance of StorageResolve200ResponseAnyOfAnyOf1Hcp from a JSON string
storage_resolve200_response_any_of_any_of1_hcp_instance = StorageResolve200ResponseAnyOfAnyOf1Hcp.from_json(json)
# print the JSON string representation of the object
print(StorageResolve200ResponseAnyOfAnyOf1Hcp.to_json())

# convert the object into a dict
storage_resolve200_response_any_of_any_of1_hcp_dict = storage_resolve200_response_any_of_any_of1_hcp_instance.to_dict()
# create an instance of StorageResolve200ResponseAnyOfAnyOf1Hcp from a dict
storage_resolve200_response_any_of_any_of1_hcp_from_dict = StorageResolve200ResponseAnyOfAnyOf1Hcp.from_dict(storage_resolve200_response_any_of_any_of1_hcp_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
