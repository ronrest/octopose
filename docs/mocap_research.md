# Mocap Research

--------------------------------------------------------------------------------

- [Main Docs](../README.md)

--------------------------------------------------------------------------------


## Research on mediapipe mocap library

```
@mediapipe/tasks-vision

pnpm install @mediapipe/tasks-vision
```

- Uses WASM. 
- Uses deep learning models developed by google.

Below are some of the subcomponents of the library, with relaed functionality.

### Blendshapes

- https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker
- Blenshape Model
    - https://storage.googleapis.com/mediapipe-assets/Model%20Card%20Blendshape%20V2.pdf

A lightweight model to predict 52 facial blendshapes from facial landmarks in real time. 

`Blendshape prediction model`


```
1. browDownLeft
2. browDownRight
3. browInnerUp
4. browOuterUpLeft
5. browOuterUpRight
6. cheekPuff (blendshape predicted by the FaceMesh model)
7. cheekSquintLeft
8. cheekSquintRight
9. eyeBlinkLeft
10. eyeBlinkRight
11. eyeLookDownLeft
12. eyeLookDownRight
13. eyeLookInLeft
14. eyeLookInRight
15. eyeLookOutLeft
16. eyeLookOutRight
17. eyeLookUpLeft
18. eyeLookUpRight
19. eyeSquintLeft
20. eyeSquintRight
21. eyeWideLeft
22. eyeWideRight
23. jawForward
24. jawLeft
25. jawOpen
26. jawRight
27. mouthClose
28. mouthDimpleLeft
29. mouthDimpleRight
30. mouthFrownLeft
31. mouthFrownRight
32. mouthFunnel
33. mouthLeft
34. mouthLowerDownLeft
35. mouthLowerDownRight
36. mouthPressLeft
37. mouthPressRight
38. mouthPucker
39. mouthRight
40. mouthRollLower
41. mouthRollUpper
42. mouthShrugLower
43. mouthShrugUpper
44. mouthSmileLeft
45. mouthSmileRight
46. mouthStretchLeft
47. mouthStretchRight
48. mouthUpperUpLeft
49. mouthUpperUpRight
50. noseSneerLeft
51. noseSneerRight
52. tongueOut
```



### MediaPipe Face Landmarker

- https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker
- https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker/index#models
- Face mesh model
    - https://storage.googleapis.com/mediapipe-assets/Model%20Card%20MediaPipe%20Face%20Mesh%20V2.pdf


`MediaPipe Face Landmarker (Face mesh model)`

For getting face meshes.

![alt text](images/facemesh.png)



# Face Detection

https://developers.google.com/edge/mediapipe/solutions/vision/face_detector
- Model Card:
    - https://storage.googleapis.com/mediapipe-assets/MediaPipe%20BlazeFace%20Model%20Card%20(Short%20Range).pdf

```
MODEL:   BlazeFace (short-range)      INPUT SHAPE: 128 x 128

```



### MediaPipe Pose Landmarker

- https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker
- Model 
    - https://storage.googleapis.com/mediapipe-assets/Model%20Card%20BlazePose%20GHUM%203D.pdf




MODELS

```
MODEL BUNDLE                    INPUT SHAPE                         DATA TYPE
Pose landmarker (lite)          Pose detector:   224 x 224 x 3
                                Pose landmarker: 256 x 256 x 3      float 16
Pose landmarker (Full)          Pose detector:   224 x 224 x 3
                                Pose landmarker: 256 x 256 x 3      float 16
Pose landmarker (Heavy)         Pose detector:   224 x 224 x 3
                                Pose landmarker: 256 x 256 x 3      float 16                       

```

**Pose landmarker model**


![alt text](images/pose_body_landmarks.png)


```
0 - nose
1 - left eye (inner)
2 - left eye
3 - left eye (outer)
4 - right eye (inner)
5 - right eye
6 - right eye (outer)
7 - left ear
8 - right ear
9 - mouth (left)
10 - mouth (right)
11 - left shoulder
12 - right shoulder
13 - left elbow
14 - right elbow
15 - left wrist
16 - right wrist
17 - left pinky
18 - right pinky
19 - left index
20 - right index
21 - left thumb
22 - right thumb
23 - left hip
24 - right hip
25 - left knee
26 - right knee
27 - left ankle
28 - right ankle
29 - left heel
30 - right heel
31 - left foot index
32 - right foot index
```



### MediaPipe hand Gesture Recognizer

- https://developers.google.com/edge/mediapipe/solutions/vision/gesture_recognizer
- https://developers.google.com/edge/mediapipe/solutions/vision/gesture_recognizer/web_js
- MODel card: https://storage.googleapis.com/mediapipe-assets/gesture_recognizer/model_card_hand_gesture_classification_with_faireness_2022.pdf


`MediaPipe Gesture Recognizer`

```
INPUT: 192 x 192, 224 x 224
```

![alt text](images/hand-landmarks.png)


Classification of gestures

```
0 - Unrecognized gesture, label: Unknown
1 - Closed fist, label: Closed_Fist
2 - Open palm, label: Open_Palm
3 - Pointing up, label: Pointing_Up
4 - Thumbs down, label: Thumb_Down
5 - Thumbs up, label: Thumb_Up
6 - Victory, label: Victory
7 - Love, label: ILoveYou
```


### MediaPipe Hand Landmarker 

- https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker


`MediaPipe Hand Landmarker `

```
MODEL:      HandLandmarker (full)	
INMPUTS:    192 x 192, 224 x 224    float 16
```

![alt text](images/hand-landmarks.png)


Performance on a pixel 6 phone:

```
Model Name                      CPU Latency        GPU Latency
HandLandmarker (full)           17.12ms            12.27ms
```




## Efficiency notes

Consider the following approaches to improve efficiency:
- Set a webcam capture resolution that is low.
- Potentially reduce te resolution even further to feed into the mocap model for inference:
    - e.g. downscale to `256 × 144` before feeding to the model.
- The MediaPipe model, by default runs synchronously on the main thread, which can make the UI unresponsive, make use of a worker to offload the work to a parallel process.
