# DelegateGrantsList200ResponseInner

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
from openapi_client.models.delegate_grants_list200_response_inner import DelegateGrantsList200ResponseInner

# TODO update the JSON string below
json = "{}"
# create an instance of DelegateGrantsList200ResponseInner from a JSON string
delegate_grants_list200_response_inner_instance = DelegateGrantsList200ResponseInner.from_json(json)
# print the JSON string representation of the object
print(DelegateGrantsList200ResponseInner.to_json())

# convert the object into a dict
delegate_grants_list200_response_inner_dict = delegate_grants_list200_response_inner_instance.to_dict()
# create an instance of DelegateGrantsList200ResponseInner from a dict
delegate_grants_list200_response_inner_from_dict = DelegateGrantsList200ResponseInner.from_dict(delegate_grants_list200_response_inner_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
