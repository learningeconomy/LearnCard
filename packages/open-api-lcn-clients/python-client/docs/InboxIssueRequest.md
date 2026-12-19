# InboxIssueRequest

## Properties

| Name                | Type                                                                    | Description                                                                                                                                                                                                            | Notes      |
| ------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| **recipient**       | [**InboxIssueRequestRecipient**](InboxIssueRequestRecipient.md)         |                                                                                                                                                                                                                        |
| **credential**      | [**InboxIssueRequestCredential**](InboxIssueRequestCredential.md)       |                                                                                                                                                                                                                        | [optional] |
| **template_uri**    | **str**                                                                 | URI of a boost template to use for issuance. The boost credential will be resolved and used. Mutually exclusive with credential field.                                                                                 | [optional] |
| **refresh**         | **bool**                                                                | Allocate managed refresh before signing. Requires unsigned content and a registered signing authority; binds the holder on claim.                                                                                      | [optional] |
| **idempotency_key** | **str**                                                                 | Issuer-scoped replay key. Ordinary issuance uses the durable inbox queue: confirmed results replay for 24 hours; uncertain outcomes remain blocked for reconciliation. Managed refresh retains its existing lifecycle. | [optional] |
| **configuration**   | [**InboxIssueRequestConfiguration**](InboxIssueRequestConfiguration.md) |                                                                                                                                                                                                                        | [optional] |

## Example

```python
from openapi_client.models.inbox_issue_request import InboxIssueRequest

# TODO update the JSON string below
json = "{}"
# create an instance of InboxIssueRequest from a JSON string
inbox_issue_request_instance = InboxIssueRequest.from_json(json)
# print the JSON string representation of the object
print(InboxIssueRequest.to_json())

# convert the object into a dict
inbox_issue_request_dict = inbox_issue_request_instance.to_dict()
# create an instance of InboxIssueRequest from a dict
inbox_issue_request_from_dict = InboxIssueRequest.from_dict(inbox_issue_request_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
