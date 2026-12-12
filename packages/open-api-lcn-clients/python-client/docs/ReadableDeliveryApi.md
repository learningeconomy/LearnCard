# openapi_client.ReadableDeliveryApi

All URIs are relative to _/api_

| Method                                                                                              | HTTP request                           | Description                                                           |
| --------------------------------------------------------------------------------------------------- | -------------------------------------- | --------------------------------------------------------------------- |
| [**readable_delivery_create_recipient**](ReadableDeliveryApi.md#readable_delivery_create_recipient) | **POST** /readable-delivery/recipients | Create an explicitly delegated readable recipient                     |
| [**readable_delivery_disable**](ReadableDeliveryApi.md#readable_delivery_disable)                   | **POST** /readable-delivery/disable    | Disable readable delivery for a recipient you created                 |
| [**readable_delivery_read**](ReadableDeliveryApi.md#readable_delivery_read)                         | **POST** /readable-delivery/data       | Read currently consented credentials with read AND decrypt permission |

# **readable_delivery_create_recipient**

> ReadableDeliveryCreateRecipient200Response readable_delivery_create_recipient(readable_delivery_create_recipient_request)

Create an explicitly delegated readable recipient

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.readable_delivery_create_recipient200_response import ReadableDeliveryCreateRecipient200Response
from openapi_client.models.readable_delivery_create_recipient_request import ReadableDeliveryCreateRecipientRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ReadableDeliveryApi(api_client)
    readable_delivery_create_recipient_request = openapi_client.ReadableDeliveryCreateRecipientRequest() # ReadableDeliveryCreateRecipientRequest |

    try:
        # Create an explicitly delegated readable recipient
        api_response = api_instance.readable_delivery_create_recipient(readable_delivery_create_recipient_request)
        print("The response of ReadableDeliveryApi->readable_delivery_create_recipient:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ReadableDeliveryApi->readable_delivery_create_recipient: %s\n" % e)
```

### Parameters

| Name                                           | Type                                                                                    | Description | Notes |
| ---------------------------------------------- | --------------------------------------------------------------------------------------- | ----------- | ----- |
| **readable_delivery_create_recipient_request** | [**ReadableDeliveryCreateRecipientRequest**](ReadableDeliveryCreateRecipientRequest.md) |             |

### Return type

[**ReadableDeliveryCreateRecipient200Response**](ReadableDeliveryCreateRecipient200Response.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **readable_delivery_disable**

> bool readable_delivery_disable(readable_delivery_disable_request)

Disable readable delivery for a recipient you created

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.readable_delivery_disable_request import ReadableDeliveryDisableRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ReadableDeliveryApi(api_client)
    readable_delivery_disable_request = openapi_client.ReadableDeliveryDisableRequest() # ReadableDeliveryDisableRequest |

    try:
        # Disable readable delivery for a recipient you created
        api_response = api_instance.readable_delivery_disable(readable_delivery_disable_request)
        print("The response of ReadableDeliveryApi->readable_delivery_disable:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ReadableDeliveryApi->readable_delivery_disable: %s\n" % e)
```

### Parameters

| Name                                  | Type                                                                    | Description | Notes |
| ------------------------------------- | ----------------------------------------------------------------------- | ----------- | ----- |
| **readable_delivery_disable_request** | [**ReadableDeliveryDisableRequest**](ReadableDeliveryDisableRequest.md) |             |

### Return type

**bool**

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **readable_delivery_read**

> ReadableDeliveryRead200Response readable_delivery_read(readable_delivery_read_request)

Read currently consented credentials with read AND decrypt permission

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.readable_delivery_read200_response import ReadableDeliveryRead200Response
from openapi_client.models.readable_delivery_read_request import ReadableDeliveryReadRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ReadableDeliveryApi(api_client)
    readable_delivery_read_request = openapi_client.ReadableDeliveryReadRequest() # ReadableDeliveryReadRequest |

    try:
        # Read currently consented credentials with read AND decrypt permission
        api_response = api_instance.readable_delivery_read(readable_delivery_read_request)
        print("The response of ReadableDeliveryApi->readable_delivery_read:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ReadableDeliveryApi->readable_delivery_read: %s\n" % e)
```

### Parameters

| Name                               | Type                                                              | Description | Notes |
| ---------------------------------- | ----------------------------------------------------------------- | ----------- | ----- |
| **readable_delivery_read_request** | [**ReadableDeliveryReadRequest**](ReadableDeliveryReadRequest.md) |             |

### Return type

[**ReadableDeliveryRead200Response**](ReadableDeliveryRead200Response.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)
