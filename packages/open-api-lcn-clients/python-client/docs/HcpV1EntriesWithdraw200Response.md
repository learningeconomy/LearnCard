# HcpV1EntriesWithdraw200Response

## Properties

| Name          | Type    | Description | Notes      |
| ------------- | ------- | ----------- | ---------- |
| **ref**       | **str** |             | [optional] |
| **entry_id**  | **str** |             | [optional] |
| **status**    | **str** |             |
| **timestamp** | **str** |             |

## Example

```python
from openapi_client.models.hcp_v1_entries_withdraw200_response import HcpV1EntriesWithdraw200Response

# TODO update the JSON string below
json = "{}"
# create an instance of HcpV1EntriesWithdraw200Response from a JSON string
hcp_v1_entries_withdraw200_response_instance = HcpV1EntriesWithdraw200Response.from_json(json)
# print the JSON string representation of the object
print(HcpV1EntriesWithdraw200Response.to_json())

# convert the object into a dict
hcp_v1_entries_withdraw200_response_dict = hcp_v1_entries_withdraw200_response_instance.to_dict()
# create an instance of HcpV1EntriesWithdraw200Response from a dict
hcp_v1_entries_withdraw200_response_from_dict = HcpV1EntriesWithdraw200Response.from_dict(hcp_v1_entries_withdraw200_response_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
