# PublicShareLinksClrEndorsementCountsRequest

## Properties

| Name             | Type                                                                                                        | Description | Notes      |
| ---------------- | ----------------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **share**        | [**PublicShareLinksClrEndorsementCountsRequestShare**](PublicShareLinksClrEndorsementCountsRequestShare.md) |             |
| **capability**   | **str**                                                                                                     |             |
| **passcode**     | **str**                                                                                                     |             | [optional] |
| **access_token** | **str**                                                                                                     |             | [optional] |
| **target_ids**   | **List[str]**                                                                                               |             |

## Example

```python
from openapi_client.models.public_share_links_clr_endorsement_counts_request import PublicShareLinksClrEndorsementCountsRequest

# TODO update the JSON string below
json = "{}"
# create an instance of PublicShareLinksClrEndorsementCountsRequest from a JSON string
public_share_links_clr_endorsement_counts_request_instance = PublicShareLinksClrEndorsementCountsRequest.from_json(json)
# print the JSON string representation of the object
print(PublicShareLinksClrEndorsementCountsRequest.to_json())

# convert the object into a dict
public_share_links_clr_endorsement_counts_request_dict = public_share_links_clr_endorsement_counts_request_instance.to_dict()
# create an instance of PublicShareLinksClrEndorsementCountsRequest from a dict
public_share_links_clr_endorsement_counts_request_from_dict = PublicShareLinksClrEndorsementCountsRequest.from_dict(public_share_links_clr_endorsement_counts_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
