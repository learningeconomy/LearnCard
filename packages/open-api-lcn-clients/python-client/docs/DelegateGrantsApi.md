# openapi_client.DelegateGrantsApi

All URIs are relative to _/api_

| Method                                                                    | HTTP request                         | Description             |
| ------------------------------------------------------------------------- | ------------------------------------ | ----------------------- |
| [**delegate_grants_create**](DelegateGrantsApi.md#delegate_grants_create) | **POST** /delegate-grant/create      | Create a delegate grant |
| [**delegate_grants_get**](DelegateGrantsApi.md#delegate_grants_get)       | **GET** /delegate-grant/{id}         | Get a delegate grant    |
| [**delegate_grants_list**](DelegateGrantsApi.md#delegate_grants_list)     | **POST** /delegate-grant/list        | List my delegate grants |
| [**delegate_grants_revoke**](DelegateGrantsApi.md#delegate_grants_revoke) | **POST** /delegate-grant/{id}/revoke | Revoke a delegate grant |

# **delegate_grants_create**

> DelegateGrantsCreate200Response delegate_grants_create(delegate_grants_create_request)

Create a delegate grant

Lets the service holding the named did:key issue on behalf of your profile. Returns the challenge and audience to hand to that service.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.delegate_grants_create200_response import DelegateGrantsCreate200Response
from openapi_client.models.delegate_grants_create_request import DelegateGrantsCreateRequest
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
    api_instance = openapi_client.DelegateGrantsApi(api_client)
    delegate_grants_create_request = openapi_client.DelegateGrantsCreateRequest() # DelegateGrantsCreateRequest |

    try:
        # Create a delegate grant
        api_response = api_instance.delegate_grants_create(delegate_grants_create_request)
        print("The response of DelegateGrantsApi->delegate_grants_create:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling DelegateGrantsApi->delegate_grants_create: %s\n" % e)
```

### Parameters

| Name                               | Type                                                              | Description | Notes |
| ---------------------------------- | ----------------------------------------------------------------- | ----------- | ----- |
| **delegate_grants_create_request** | [**DelegateGrantsCreateRequest**](DelegateGrantsCreateRequest.md) |             |

### Return type

[**DelegateGrantsCreate200Response**](DelegateGrantsCreate200Response.md)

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

# **delegate_grants_get**

> DelegateGrantsGet200Response delegate_grants_get(id)

Get a delegate grant

Get a delegate grant that your profile owns

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.delegate_grants_get200_response import DelegateGrantsGet200Response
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
    api_instance = openapi_client.DelegateGrantsApi(api_client)
    id = 'id_example' # str |

    try:
        # Get a delegate grant
        api_response = api_instance.delegate_grants_get(id)
        print("The response of DelegateGrantsApi->delegate_grants_get:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling DelegateGrantsApi->delegate_grants_get: %s\n" % e)
```

### Parameters

| Name   | Type    | Description | Notes |
| ------ | ------- | ----------- | ----- |
| **id** | **str** |             |

### Return type

[**DelegateGrantsGet200Response**](DelegateGrantsGet200Response.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **404**     | Not found                  | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **delegate_grants_list**

> List[DelegateGrantsList200ResponseInner] delegate_grants_list(delegate_grants_list_request=delegate_grants_list_request)

List my delegate grants

List the delegate grants that your profile owns, newest first

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.delegate_grants_list200_response_inner import DelegateGrantsList200ResponseInner
from openapi_client.models.delegate_grants_list_request import DelegateGrantsListRequest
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
    api_instance = openapi_client.DelegateGrantsApi(api_client)
    delegate_grants_list_request = openapi_client.DelegateGrantsListRequest() # DelegateGrantsListRequest |  (optional)

    try:
        # List my delegate grants
        api_response = api_instance.delegate_grants_list(delegate_grants_list_request=delegate_grants_list_request)
        print("The response of DelegateGrantsApi->delegate_grants_list:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling DelegateGrantsApi->delegate_grants_list: %s\n" % e)
```

### Parameters

| Name                             | Type                                                          | Description | Notes      |
| -------------------------------- | ------------------------------------------------------------- | ----------- | ---------- |
| **delegate_grants_list_request** | [**DelegateGrantsListRequest**](DelegateGrantsListRequest.md) |             | [optional] |

### Return type

[**List[DelegateGrantsList200ResponseInner]**](DelegateGrantsList200ResponseInner.md)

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

# **delegate_grants_revoke**

> bool delegate_grants_revoke(id)

Revoke a delegate grant

Revoke a delegate grant that your profile owns. Revoking an already revoked grant succeeds.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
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
    api_instance = openapi_client.DelegateGrantsApi(api_client)
    id = 'id_example' # str |

    try:
        # Revoke a delegate grant
        api_response = api_instance.delegate_grants_revoke(id)
        print("The response of DelegateGrantsApi->delegate_grants_revoke:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling DelegateGrantsApi->delegate_grants_revoke: %s\n" % e)
```

### Parameters

| Name   | Type    | Description | Notes |
| ------ | ------- | ----------- | ----- |
| **id** | **str** |             |

### Return type

**bool**

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: Not defined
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
