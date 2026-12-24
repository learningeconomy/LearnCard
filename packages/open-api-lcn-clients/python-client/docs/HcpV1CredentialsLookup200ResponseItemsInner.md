# HcpV1CredentialsLookup200ResponseItemsInner

## Properties

| Name           | Type    | Description | Notes      |
| -------------- | ------- | ----------- | ---------- |
| **source_key** | **str** |             |
| **state**      | **str** |             |
| **entry_id**   | **str** |             | [optional] |

## Example

```python
from openapi_client.models.hcp_v1_credentials_lookup200_response_items_inner import HcpV1CredentialsLookup200ResponseItemsInner

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1CredentialsLookup200ResponseItemsInner from a JSON string
hcp_v1_credentials_lookup200_response_items_inner_instance = HcpV1CredentialsLookup200ResponseItemsInner.from_json(json)
# print the JSON string representation of the object
print(HcpV1CredentialsLookup200ResponseItemsInner.to_json())

# convert the object into a dict
hcp_v1_credentials_lookup200_response_items_inner_dict = hcp_v1_credentials_lookup200_response_items_inner_instance.to_dict()
# create an instance of HcpV1CredentialsLookup200ResponseItemsInner from a dict
hcp_v1_credentials_lookup200_response_items_inner_from_dict = HcpV1CredentialsLookup200ResponseItemsInner.from_dict(hcp_v1_credentials_lookup200_response_items_inner_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
