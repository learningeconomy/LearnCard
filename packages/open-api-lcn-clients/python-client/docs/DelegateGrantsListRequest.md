# DelegateGrantsListRequest

## Properties

| Name      | Type    | Description | Notes      |
| --------- | ------- | ----------- | ---------- |
| **limit** | **int** |             | [optional] |

## Example

```python
from openapi_client.models.delegate_grants_list_request import DelegateGrantsListRequest

# TODO update the JSON string below
json = "{}"
# create an instance of DelegateGrantsListRequest from a JSON string
delegate_grants_list_request_instance = DelegateGrantsListRequest.from_json(json)
# print the JSON string representation of the object
print(DelegateGrantsListRequest.to_json())

# convert the object into a dict
delegate_grants_list_request_dict = delegate_grants_list_request_instance.to_dict()
# create an instance of DelegateGrantsListRequest from a dict
delegate_grants_list_request_from_dict = DelegateGrantsListRequest.from_dict(delegate_grants_list_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
