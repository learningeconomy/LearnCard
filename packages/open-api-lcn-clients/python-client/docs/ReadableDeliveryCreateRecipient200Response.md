# ReadableDeliveryCreateRecipient200Response

## Properties

| Name                   | Type     | Description | Notes |
| ---------------------- | -------- | ----------- | ----- |
| **profile_id**         | **str**  |             |
| **did**                | **str**  |             |
| **display_name**       | **str**  |             |
| **agent_did**          | **str**  |             |
| **enabled**            | **bool** |             |
| **disclosure_version** | **str**  |             |

## Example

```python
from openapi_client.models.readable_delivery_create_recipient200_response import ReadableDeliveryCreateRecipient200Response

# TODO update the JSON string below
json = "{}"
# create an instance of ReadableDeliveryCreateRecipient200Response from a JSON string
readable_delivery_create_recipient200_response_instance = ReadableDeliveryCreateRecipient200Response.from_json(json)
# print the JSON string representation of the object
print(ReadableDeliveryCreateRecipient200Response.to_json())

# convert the object into a dict
readable_delivery_create_recipient200_response_dict = readable_delivery_create_recipient200_response_instance.to_dict()
# create an instance of ReadableDeliveryCreateRecipient200Response from a dict
readable_delivery_create_recipient200_response_from_dict = ReadableDeliveryCreateRecipient200Response.from_dict(readable_delivery_create_recipient200_response_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
