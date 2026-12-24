# ClrChildEndorsementsRegisterRequest

## Properties

| Name           | Type                                                                                                        | Description | Notes |
| -------------- | ----------------------------------------------------------------------------------------------------------- | ----------- | ----- |
| **share**      | [**PublicShareLinksClrEndorsementCountsRequestShare**](PublicShareLinksClrEndorsementCountsRequestShare.md) |             |
| **capability** | **str**                                                                                                     |             |
| **target_ids** | **List[str]**                                                                                               |             |

## Example

```python
from openapi_client.models.clr_child_endorsements_register_request import ClrChildEndorsementsRegisterRequest

# TODO update the JSON string below
json = "{}"
# create an instance of ClrChildEndorsementsRegisterRequest from a JSON string
clr_child_endorsements_register_request_instance = ClrChildEndorsementsRegisterRequest.from_json(json)
# print the JSON string representation of the object
print(ClrChildEndorsementsRegisterRequest.to_json())

# convert the object into a dict
clr_child_endorsements_register_request_dict = clr_child_endorsements_register_request_instance.to_dict()
# create an instance of ClrChildEndorsementsRegisterRequest from a dict
clr_child_endorsements_register_request_from_dict = ClrChildEndorsementsRegisterRequest.from_dict(clr_child_endorsements_register_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
