# DelegateGrantsCreateRequest

## Properties

| Name             | Type    | Description | Notes      |
| ---------------- | ------- | ----------- | ---------- |
| **name**         | **str** |             |
| **description**  | **str** |             | [optional] |
| **delegate_did** | **str** |             |
| **scope**        | **str** |             |
| **expires_at**   | **str** |             |

## Example

```python
from openapi_client.models.delegate_grants_create_request import DelegateGrantsCreateRequest

# TODO update the JSON string below
json = "{}"
# create an instance of DelegateGrantsCreateRequest from a JSON string
delegate_grants_create_request_instance = DelegateGrantsCreateRequest.from_json(json)
# print the JSON string representation of the object
print(DelegateGrantsCreateRequest.to_json())

# convert the object into a dict
delegate_grants_create_request_dict = delegate_grants_create_request_instance.to_dict()
# create an instance of DelegateGrantsCreateRequest from a dict
delegate_grants_create_request_from_dict = DelegateGrantsCreateRequest.from_dict(delegate_grants_create_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
