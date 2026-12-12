# DelegateGrantsGet200Response

## Properties

| Name                     | Type         | Description | Notes      |
| ------------------------ | ------------ | ----------- | ---------- |
| **id**                   | **str**      |             |
| **name**                 | **str**      |             |
| **description**          | **str**      |             | [optional] |
| **challenge**            | **str**      |             |
| **status**               | **str**      |             |
| **scope**                | **str**      |             |
| **act_as**               | **object**   |             | [optional] |
| **created_at**           | **datetime** |             |
| **expires_at**           | **datetime** |             |
| **delegate_did**         | **str**      |             |
| **owner_profile_id**     | **str**      |             |
| **effective_profile_id** | **str**      |             |
| **audience**             | **str**      |             |
| **created_by**           | **str**      |             |

## Example

```python
from openapi_client.models.delegate_grants_get200_response import DelegateGrantsGet200Response

# TODO update the JSON string below
json = "{}"
# create an instance of DelegateGrantsGet200Response from a JSON string
delegate_grants_get200_response_instance = DelegateGrantsGet200Response.from_json(json)
# print the JSON string representation of the object
print(DelegateGrantsGet200Response.to_json())

# convert the object into a dict
delegate_grants_get200_response_dict = delegate_grants_get200_response_instance.to_dict()
# create an instance of DelegateGrantsGet200Response from a dict
delegate_grants_get200_response_from_dict = DelegateGrantsGet200Response.from_dict(delegate_grants_get200_response_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
