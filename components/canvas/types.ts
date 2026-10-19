// Canvas element types

export type Point = { x: number; y: number };

export type ElementType = 
  | "selection"
  | "rectangle" 
  | "ellipse" 
  | "line" 
  | "arrow" 
  | "freedraw"
  | "text"
  | "image";

export type StrokeStyle = "solid" | "dashed" | "dotted";
export type Sloppiness = "architect" | "artist" | "cartoonist";
export type EdgeStyle = "sharp" | "round";

export interface BaseElement {
  id: string;
  type: ElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  strokeColor: string;
  fillColor: string;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
  sloppiness: Sloppiness;
  opacity: number;
  isDeleted: boolean;
  shadow?: boolean;
  /** PDF page this annotation sits on; it follows the page when it moves, rotates, crops or scales. */
  pageId?: string;
  /** The page's world transform when the element was last synced to it (see `pageWorldTransform`). */
  anchor?: [number, number, number, number, number, number];
}

export interface RectangleElement extends BaseElement {
  type: "rectangle";
  edgeStyle: EdgeStyle;
  cornerRadius?: number;
}

export interface EllipseElement extends BaseElement {
  type: "ellipse";
}

export interface LineElement extends BaseElement {
  type: "line";
  points: Point[];
}

export interface ArrowElement extends BaseElement {
  type: "arrow";
  points: Point[];
  startArrowhead: "arrow" | "bar" | "dot" | null;
  endArrowhead: "arrow" | "bar" | "dot" | null;
}

export interface FreedrawElement extends BaseElement {
  type: "freedraw";
  points: Point[];
  pressures: number[];
  highlighter?: boolean;
}

export interface TextElement extends BaseElement {
  type: "text";
  text: string;
  fontSize: number;
  fontFamily: string;
  textAlign: "left" | "center" | "right";
  /** A sticky note: the text sits on a paper square filled with `fillColor`. */
  note?: boolean;
}

/** A placed picture (logo, photo, signature); the pixels live in the image store under `imageId`. */
export interface ImageElement extends BaseElement {
  type: "image";
  imageId: string;
}

export type CanvasElement = 
  | RectangleElement 
  | EllipseElement 
  | LineElement 
  | ArrowElement 
  | FreedrawElement
  | TextElement
  | ImageElement;

export interface CanvasState {
  elements: CanvasElement[];
  selectedElementIds: Set<string>;
  activeTool: ElementType;
  zoom: number;
  scrollX: number;
  scrollY: number;
  strokeColor: string;
  fillColor: string;
  strokeWidth: number;
}

export interface CanvasAction {
  type: string;
  payload?: any;
}
