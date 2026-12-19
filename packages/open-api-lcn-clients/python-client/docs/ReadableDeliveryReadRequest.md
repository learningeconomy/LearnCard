# ReadableDeliveryReadRequest

## Properties

| Name             | Type    | Description | Notes                      |
| ---------------- | ------- | ----------- | -------------------------- |
| **contract_uri** | **str** |             |
| **did**          | **str** |             |
| **limit**        | **int** |             | [optional] [default to 10] |
| **cursor**       | **str** |             | [optional]                 |

## Example

```python
from openapi_client.models.readable_delivery_read_request import ReadableDeliveryReadRequest

# TODO update the JSON string below
json = "{}"
# create an instance of ReadableDeliveryReadRequest from a JSON string
readable_delivery_read_request_instance = ReadableDeliveryReadRequest.from_json(json)
# print the JSON string representation of the object
print(ReadableDeliveryReadRequest.to_json())

# convert the object into a dict
readable_delivery_read_request_dict = readable_delivery_read_request_instance.to_dict()
# create an instance of ReadableDeliveryReadRequest from a dict
readable_delivery_read_request_from_dict = ReadableDeliveryReadRequest.from_dict(readable_delivery_read_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
