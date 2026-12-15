# Three ways in

- **The app** (menu entry **IFClite**): pick a use case (with one it is preselected); its readable IFC
  models are listed. Click a model to select it; on the right the selection is shown in its model.
- **The viewer "3D (IFClite)"** in the viewer bar: when another app, e.g. the Instances plugin, selects an
  IFC element, a platform building or an IFC file reference, the viewer shows it in the models of its
  project. An element is selected and framed, a storey shown alone, a building or project as a whole.
- **The format viewer "IFC (IFClite)"**: opens an IFC file another app passes on, e.g. a document of an
  AAS.

Clicking an element in the model makes it the selection of the PluginHost, so the other viewers follow.
Moving between buildings, storeys and elements of the same building does not reload the models.

Messages: *"Kein Use Case dieser App, in dem du IFC-Modelle lesen darfst."*, *"Keine veröffentlichten
IFC-Modelle in diesem Use Case, die du lesen darfst."*, *"Diesen Knoten gibt es in keinem Use Case, den
du lesen darfst."*, *"Das Element hat keine IFC-GlobalId und kann im Modell nicht gezeigt werden."*,
*"Element in keinem geladenen Modell gefunden."*
