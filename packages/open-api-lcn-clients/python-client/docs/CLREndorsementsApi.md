# openapi_client.CLREndorsementsApi

All URIs are relative to _/api_

| Method                                                                                                               | HTTP request                                      | Description                      |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | -------------------------------- |
| [**clr_child_endorsements_get_owned_visibility**](CLREndorsementsApi.md#clr_child_endorsements_get_owned_visibility) | **POST** /clr-child-endorsements/owned-visibility | Get owned endorsement visibility |
| [**clr_child_endorsements_register**](CLREndorsementsApi.md#clr_child_endorsements_register)                         | **POST** /clr-child-endorsements/register         | Register endorsement share grant |
| [**clr_child_endorsements_set_visibility**](CLREndorsementsApi.md#clr_child_endorsements_set_visibility)             | **POST** /clr-child-endorsements/visibility       | Set endorsement visibility       |

# **clr_child_endorsements_get_owned_visibility**

> List[str] clr_child_endorsements_get_owned_visibility(clr_child_endorsements_get_owned_visibility_request)

Get owned endorsement visibility

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.clr_child_endorsements_get_owned_visibility_request import ClrChildEndorsementsGetOwnedVisibilityRequest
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
    api_instance = openapi_client.CLREndorsementsApi(api_client)
    clr_child_endorsements_get_owned_visibility_request = openapi_client.ClrChildEndorsementsGetOwnedVisibilityRequest() # ClrChildEndorsementsGetOwnedVisibilityRequest |

    try:
        # Get owned endorsement visibility
        api_response = api_instance.clr_child_endorsements_get_owned_visibility(clr_child_endorsements_get_owned_visibility_request)
        print("The response of CLREndorsementsApi->clr_child_endorsements_get_owned_visibility:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling CLREndorsementsApi->clr_child_endorsements_get_owned_visibility: %s\n" % e)
```

### Parameters

| Name                                                    | Type                                                                                                  | Description | Notes |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ----------- | ----- |
| **clr_child_endorsements_get_owned_visibility_request** | [**ClrChildEndorsementsGetOwnedVisibilityRequest**](ClrChildEndorsementsGetOwnedVisibilityRequest.md) |             |

### Return type

**List[str]**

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

# **clr_child_endorsements_register**

> ShareLinksPutAttachmentChunk200Response clr_child_endorsements_register(clr_child_endorsements_register_request)

Register endorsement share grant

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.clr_child_endorsements_register_request import ClrChildEndorsementsRegisterRequest
from openapi_client.models.share_links_put_attachment_chunk200_response import ShareLinksPutAttachmentChunk200Response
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
    api_instance = openapi_client.CLREndorsementsApi(api_client)
    clr_child_endorsements_register_request = openapi_client.ClrChildEndorsementsRegisterRequest() # ClrChildEndorsementsRegisterRequest |

    try:
        # Register endorsement share grant
        api_response = api_instance.clr_child_endorsements_register(clr_child_endorsements_register_request)
        print("The response of CLREndorsementsApi->clr_child_endorsements_register:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling CLREndorsementsApi->clr_child_endorsements_register: %s\n" % e)
```

### Parameters

| Name                                        | Type                                                                              | Description | Notes |
| ------------------------------------------- | --------------------------------------------------------------------------------- | ----------- | ----- |
| **clr_child_endorsements_register_request** | [**ClrChildEndorsementsRegisterRequest**](ClrChildEndorsementsRegisterRequest.md) |             |

### Return type

[**ShareLinksPutAttachmentChunk200Response**](ShareLinksPutAttachmentChunk200Response.md)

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

# **clr_child_endorsements_set_visibility**

> ShareLinksPutAttachmentChunk200Response clr_child_endorsements_set_visibility(clr_child_endorsements_set_visibility_request)

Set endorsement visibility

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.clr_child_endorsements_set_visibility_request import ClrChildEndorsementsSetVisibilityRequest
from openapi_client.models.share_links_put_attachment_chunk200_response import ShareLinksPutAttachmentChunk200Response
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
    api_instance = openapi_client.CLREndorsementsApi(api_client)
    clr_child_endorsements_set_visibility_request = openapi_client.ClrChildEndorsementsSetVisibilityRequest() # ClrChildEndorsementsSetVisibilityRequest |

    try:
        # Set endorsement visibility
        api_response = api_instance.clr_child_endorsements_set_visibility(clr_child_endorsements_set_visibility_request)
        print("The response of CLREndorsementsApi->clr_child_endorsements_set_visibility:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling CLREndorsementsApi->clr_child_endorsements_set_visibility: %s\n" % e)
```

### Parameters

| Name                                              | Type                                                                                        | Description | Notes |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------- | ----------- | ----- |
| **clr_child_endorsements_set_visibility_request** | [**ClrChildEndorsementsSetVisibilityRequest**](ClrChildEndorsementsSetVisibilityRequest.md) |             |

### Return type

[**ShareLinksPutAttachmentChunk200Response**](ShareLinksPutAttachmentChunk200Response.md)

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
