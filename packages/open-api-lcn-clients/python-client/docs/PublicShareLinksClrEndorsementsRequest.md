# PublicShareLinksClrEndorsementsRequest

## Properties

| Name             | Type                                                                                              | Description | Notes      |
| ---------------- | ------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **share**        | [**PublicShareLinksClrEndorsementsRequestShare**](PublicShareLinksClrEndorsementsRequestShare.md) |             |
| **capability**   | **str**                                                                                           |             |
| **target_id**    | **str**                                                                                           |             |
| **passcode**     | **str**                                                                                           |             | [optional] |
| **access_token** | **str**                                                                                           |             | [optional] |

## Example

```python
from openapi_client.models.public_share_links_clr_endorsements_request import PublicShareLinksClrEndorsementsRequest

# TODO update the JSON string below
json = "{}"
# create an instance of PublicShareLinksClrEndorsementsRequest from a JSON string
public_share_links_clr_endorsements_request_instance = PublicShareLinksClrEndorsementsRequest.from_json(json)
# print the JSON string representation of the object
print(PublicShareLinksClrEndorsementsRequest.to_json())

# convert the object into a dict
public_share_links_clr_endorsements_request_dict = public_share_links_clr_endorsements_request_instance.to_dict()
# create an instance of PublicShareLinksClrEndorsementsRequest from a dict
public_share_links_clr_endorsements_request_from_dict = PublicShareLinksClrEndorsementsRequest.from_dict(public_share_links_clr_endorsements_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
