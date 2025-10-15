interface RESPData {
    value: unknown;
    remaining: string;
}

const readSimpleString = (data: string): string =>
    /^\+(\w+)\r\n/.exec(data)![1];

const readBulkString = (data: string): string => {
    const len = +/^\$(\d+)/.exec(data)![1];
    return new RegExp(String.raw`^\$\d+\r\n([\s\S]{${len}})\r\n`).exec(data)![1];
};

const readNumber = (data: string): number =>
    +/^:(\d+)\r\n/.exec(data)![1];

const readArray = (data: string): unknown[] | null => {
    const stream: unknown[] = [];
    const len = +/^\*(\d+)\r\n/.exec(data)![1];
    if (len === 0) return [];
    if (len === -1) return null;
    
    let remainingArrayData = data.slice(len.toString(10).length + 3);

    for (let i = 0; i < len; i++) {
        const { value, remaining } = parseRESP(remainingArrayData);
        stream.push(value);
        remainingArrayData = remaining;
    };

    return stream;
};

export const parseRESP = (data: string): RESPData => {
    const firstChar = data[0];
    
    if (firstChar === ":") {
        const value = readNumber(data);
        return ({
            value,
            remaining: data.slice(value.toString(10).length + 3),
        });
    };
    if (firstChar === "$") {
        const value = readBulkString(data);
        return ({
            value,
            remaining: data.slice(value.length + value.length.toString(10).length + 5),
        });
    };
    if (firstChar === "+") {
        const value = readSimpleString(data);
        return ({
            value,
            remaining: data.slice(value.length + 3),
        });
    };
    if (firstChar === "*") {
        const value = readArray(data);
        return ({
            value,
            remaining: "",
        });
    };
    
    throw new Error(`Unknown command ${firstChar}`);
};

const encodeString = (data: string): string =>
    `$${data.length.toString(10)}\r\n${data}\r\n`;

const encodeSimpleString = (data: string): string =>
    `+${data}\r\n`;

const encodeNumber = (data: number): string =>
    `:${data.toString(10)}\r\n`;

const encodeArray = (data: unknown[]): string => {
    let encoded = `*${data.length}\r\n`;
    data.forEach(ele => encoded += encodeRESP(ele));

    return encoded;
};

const encodeError = (data: Error): string =>
    `-${data.message}\r\n`;

export const encodeRESP = (data: unknown, simple?: boolean): string => {
    if (data === null) return `$-1\r\n`;
    if (simple) return encodeSimpleString(data as string);
    if (data instanceof Array) return encodeArray(data);
    if (typeof data === "string") return encodeString(data);
    if (typeof data === "number") return encodeNumber(data);
    if (data instanceof Error) return encodeError(data);

    throw new Error(`Unsupported encode type ${typeof data}`);
};
