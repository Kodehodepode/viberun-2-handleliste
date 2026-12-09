# Data dictionary

This file describes the data stored in SQL tables, JSON objects between the API and client, and in forms on the client. The description here is somewhat more abstract than the implementation might be, and is ment to create a high-level understanding of what data is being processed.

## Users

A table of the minimum necessary to support using SSO from Google or Apple.

## Lists

Shopping lists.

Data field  | Description
------------|------------
list_id     | Unique, auto-generated list id
user_id     | The user that created the list
title       | The list title, defaults to "Min liste"
created_at  | Timestamp

## List access rules

A table that ties users to lists they have access to but did not create


## Share links

A table with the necessary information to handle links that are generated to share access to lists.


## Items

Data field   | Description
-------------|------------
item_id      | Unique, auto-generated item id
item_name    | The name of the product to buy
notes        | Additional information about the product
type         | Recurring or One-time
status       | Can be "buy", "bought", or "undecided" if type is "recurring". Can be "buy" or "bought" if type is "one-time"
last_bought  | A timestamp updated every time the status is changed to "bought"
