# ReadableDeliveryRead200Response

## Properties

| Name         | Type                                                                                                    | Description | Notes      |
| ------------ | ------------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **records**  | [**List[ReadableDeliveryRead200ResponseRecordsInner]**](ReadableDeliveryRead200ResponseRecordsInner.md) |             |
| **has_more** | **bool**                                                                                                |             |
| **cursor**   | **str**                                                                                                 |             | [optional] |

## Example

```python
from openapi_client.models.readable_delivery_read200_response import ReadableDeliveryRead200Response

# TODO update the JSON string below
json = "{}"
# create an instance of ReadableDeliveryRead200Response from a JSON string
readable_delivery_read200_response_instance = ReadableDeliveryRead200Response.from_json(json)
# print the JSON string representation of the object
print(ReadableDeliveryRead200Response.to_json())

# convert the object into a dict
readable_delivery_read200_response_dict = readable_delivery_read200_response_instance.to_dict()
# create an instance of ReadableDeliveryRead200Response from a dict
readable_delivery_read200_response_from_dict = ReadableDeliveryRead200Response.from_dict(readable_delivery_read200_response_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
