"""Packs OpenCV's face cascade into the table in faces_table.blood.

python3 engine/thumb/faces.py haarcascade_frontalface_alt2.xml > engine/thumb/faces_table.blood
The file is in opencv-python-headless 4.10.0.84, under cv2/data. OpenCV 5 leaves it out.

A stage is its tree count (u8) and threshold (i16). A tree is a byte of flags, two features, then three leaves (i16).
A feature is two or three rectangles of x, y, width and height (u8), then a threshold (i16).
Flags: 1 when the second feature follows a low first one, 2 and 4 when a feature has three rectangles.
The first rectangle counts -1. The others balance it, so that a flat patch gives 0, which leaves their weights out.
"""
import struct
import sys
import xml.etree.ElementTree as ElementTree

numbers = lambda node: [float(n) for n in node.text.split()]
cascade = ElementTree.parse(sys.argv[1]).getroot()[0]
features = [[numbers(rect) for rect in feature.find('rects')] for feature in cascade.find('features')]
part = lambda value, most: struct.pack('<h', round(value / most * 32767))
table = bytearray()
for stage in cascade.find('stages'):
    trees = stage.find('weakClassifiers')
    table += bytes([len(trees)]) + part(numbers(stage.find('stageThreshold'))[0] - 1e-5, 56)
    for tree in trees:
        nodes = numbers(tree.find('internalNodes'))
        nodes = [nodes[0:4], nodes[4:8]]
        assert [n[:2] for n in nodes] in ([[0, 1], [-1, -2]], [[1, 0], [-1, -2]])
        used = [features[int(n[2])] for n in nodes]
        table.append((nodes[0][0] == 1) | (len(used[0]) == 3) << 1 | (len(used[1]) == 3) << 2)
        for rects, node in zip(used, nodes):
            areas = [w * h for _, _, w, h, _ in rects]
            assert [r[4] for r in rects] == [-1] + [areas[0] / area / (len(rects) - 1) for area in areas[1:]]
            for x, y, w, h, _ in rects:
                table += bytes([int(x), int(y), int(w), int(h)])
            table += part(node[3], 0.72)
        for leaf in numbers(tree.find('leafValues')):
            table += part(leaf, 0.93)

print('namespace thumb\n')
print('// Made by faces.py from OpenCV\'s haarcascade_frontalface_alt2.xml, by Rainer Lienhart. See THIRD-PARTY-NOTICES.md.')
print(f'priv const FACES: [u8; {len(table)}] = [')
for at in range(0, len(table), 32):
    print('    ' + ', '.join(map(str, table[at:at + 32])) + ',')
print(']')
