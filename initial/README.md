# Handleliste

An application to simplify repeated shopping runs.

## Stack

* NodeJS
* SQLite
* Vanilla HTML / JS / CSS
* Minimal SSO user system with an initial Mock Provider

## Features

A user can add and manage shopping litst, and items in these lists. 

Each user manages one or more list, and can have full access to other users lists.

A user can genearte a link to share with other users, that then get access to their list.

Everyone can read and write to every list they have access to.

Everyone can share every list they have access to with other users.

## Items

Shopping list items are of three types described below:
* Recurring
* One-time

Items have a name describing the product they represent, a status label, and a timestamp for when it was last changed to the specific state "buy".

### Recurring Items

These have three states:
* Buy, the item is not in stock
* Bought, the item is bought today
* Undecided, the item has been bought yesterday or earlier

Items that are in the "buy" state have a label titled "Kjøp". Items in the "bought" state has a label titled "Kjøpt". Items in the "undecided" state has a label titled "Kjøpt" but it is dimmed in color.

The state labels are cycled through as the user clicks the label or the line with the product text, and the database is updated to match.

### One-time items

These have two states:
* Buy, the item is not in stock
* Bought, the item is bought today

One-time items that were bought yesterday or earlier are deleted from the list automatically.


## Language

The applications code and documentation is in English. The user interface is in Norwegian, see LANG.md


## Security

This is a low-sensitivity application, where security breaches are of low consequence and ease of use is highly prioritized. As little as possible bother should be put on the user, and if two strategies exists of solving the same problem, choose the most user friendly one at the cost of security.
