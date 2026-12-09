# Viberun 2: Handleliste

A.I. usage test nr. 2: A shopping list app.

This is maybe a little less common than ToDo-list apps, but not entirely uncommon, expecting A.I. to handle it very well.

## Prompt 1

> Read the README.md file describing the application, the GUI.md file describing the user interface, the DATA.md suggesting the data structure, and LANG.md guiding translation. Based mainly on README.md but also the supporting files, generate an application according to these.

### Observations

Noticing the design and colors are very similar to the previous app i requested, maybe I was a little too excited boasting about its capability. That said, I prefer more human involvement in the design process anyway, so I am satisfied with the cleanliness of the design and see it as a good starting point.

### Problems
* Input field for adding groceries is invisible until activated
* Same field does not grow when typing, everything typed remains invisible.
* Input field for notes about the shopping item is not aligned with other input controls looking a little strange.

## Prompt 2

> Problems: Before adding an item, the input field is hard to find, give it a border similar to the dropdown menu and the notes input. Also, when adding an item, the input field remains way too small so the inputted text remains invisible. Make the input grow with the size of the container, and let the notes input drop to its own row.

### Observations

The A.I. handled this very well. Satisfying result.

## Prompt 3

> The items now cycle correctly between the three states specified in README.md. Seeing this I changed my mind. Alter the cycling so that the users clicks on state label only cycle through the "buy" and "bought" states, where the third state "undecided" only is assigned programatically when the item is bought yesterday or earlier.

### Observations

Again the A.I. handled it very well.

### Problems

The code is very strange. This is the first point at which I look at the generated code, and I see it is very hard-coded and brutally explicit. Express or smilar frameworks are not used, and all server code is put in one single file. Maybe my instructions to use vanilla JS, where I was thinking about the client-side, was interpreded also to mean avoiding server-side frameworks. Next run: be specific about organization and framework usage on the server side.

## Prompt 4

> Explain to me how the codebase handles the state of "undecided" for shopping list items. Does it happen only as part of the gui rendereing, or is the status changed in the database? What initiates the change if anything?

### Observations

It explains that the 'status' of items that are bought, but not today (probably in stock, but not sure) is set during a `cleanListItems` function whenever a list is requested by a user. I find this an acceptable solution. If I coded the app myself I would probably make a VIEW in the database on the shopping items table, where the "undecided" status of a shopping item is decided dynamically based on the timestamp in the "last_bought" field, since the nature of this status is very dynamic. Updating the list on load is also ok, I can understand this way of doing it. Next run: specify a database design including a VIEW.

Browsing the code I see that the `cleanListItems` function also handles deleting the items that are one-time buys and bought yesterday or older. Very nice. Next run: specify a database-design that keeps log of one-time buys but does not display them in the VIEW on shopping list items.

## Prompt 5

> The project in the src/ folder is currently not using common frameworks like Express.js. Refactor the project to use common packages for simplification of the code. Only edit files in the src/folder and its children.

### Observations

ChatGPT seem to handle this task without hiccups.
