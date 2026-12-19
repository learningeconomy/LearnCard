# ReadableDeliveryCreateRecipientRequest

## Properties

| Name                           | Type     | Description | Notes      |
| ------------------------------ | -------- | ----------- | ---------- |
| **profile_id**                 | **str**  |             | [optional] |
| **request_id**                 | **UUID** |             |
| **display_name**               | **str**  |             |
| **accept_delegated_authority** | **bool** |             |
| **disclosure_version**         | **str**  |             |

## Example

```python
from openapi_client.models.readable_delivery_create_recipient_request import ReadableDeliveryCreateRecipientRequest

# TODO update the JSON string below
json = "{}"
# create an instance of ReadableDeliveryCreateRecipientRequest from a JSON string
readable_delivery_create_recipient_request_instance = ReadableDeliveryCreateRecipientRequest.from_json(json)
# print the JSON string representation of the object
print(ReadableDeliveryCreateRecipientRequest.to_json())

# convert the object into a dict
readable_delivery_create_recipient_request_dict = readable_delivery_create_recipient_request_instance.to_dict()
# create an instance of ReadableDeliveryCreateRecipientRequest from a dict
readable_delivery_create_recipient_request_from_dict = ReadableDeliveryCreateRecipientRequest.from_dict(readable_delivery_create_recipient_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
