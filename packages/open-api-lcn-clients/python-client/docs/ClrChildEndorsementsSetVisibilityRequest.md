# ClrChildEndorsementsSetVisibilityRequest

## Properties

| Name               | Type    | Description | Notes |
| ------------------ | ------- | ----------- | ----- |
| **target_id**      | **str** |             |
| **endorsement_id** | **str** |             |
| **ciphertext**     | **str** |             |

## Example

```python
from openapi_client.models.clr_child_endorsements_set_visibility_request import ClrChildEndorsementsSetVisibilityRequest

# TODO update the JSON string below
json = "{}"
# create an instance of ClrChildEndorsementsSetVisibilityRequest from a JSON string
clr_child_endorsements_set_visibility_request_instance = ClrChildEndorsementsSetVisibilityRequest.from_json(json)
# print the JSON string representation of the object
print(ClrChildEndorsementsSetVisibilityRequest.to_json())

# convert the object into a dict
clr_child_endorsements_set_visibility_request_dict = clr_child_endorsements_set_visibility_request_instance.to_dict()
# create an instance of ClrChildEndorsementsSetVisibilityRequest from a dict
clr_child_endorsements_set_visibility_request_from_dict = ClrChildEndorsementsSetVisibilityRequest.from_dict(clr_child_endorsements_set_visibility_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
