# DelegateGrantsCreate200Response

## Properties

| Name          | Type    | Description | Notes |
| ------------- | ------- | ----------- | ----- |
| **grant_id**  | **str** |             |
| **challenge** | **str** |             |
| **audience**  | **str** |             |

## Example

```python
from openapi_client.models.delegate_grants_create200_response import DelegateGrantsCreate200Response

# TODO update the JSON string below
json = "{}"
# create an instance of DelegateGrantsCreate200Response from a JSON string
delegate_grants_create200_response_instance = DelegateGrantsCreate200Response.from_json(json)
# print the JSON string representation of the object
print(DelegateGrantsCreate200Response.to_json())

# convert the object into a dict
delegate_grants_create200_response_dict = delegate_grants_create200_response_instance.to_dict()
# create an instance of DelegateGrantsCreate200Response from a dict
delegate_grants_create200_response_from_dict = DelegateGrantsCreate200Response.from_dict(delegate_grants_create200_response_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
